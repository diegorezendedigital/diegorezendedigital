import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken, getConnection, itensDoML, mlGet } from "@/lib/server/ml";
import { arquivarCanceladas } from "@/lib/server/vendas-canceladas";
import { gravarEnvio } from "@/lib/server/status-envio";
import { gravarClientes, nomeLegivel } from "@/lib/server/nota-vendas";
import { envioMl } from "@/lib/envio";
import type { Envio } from "@/lib/envio";
import { calcularLucro } from "@/lib/pricing";
import { freteNaNotaML } from "@/lib/nota-fiscal";
import { atualizarFretes } from "@/lib/server/frete";
import type { Company, Product } from "@/lib/types";
import { IndiceSku } from "@/lib/sku";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PAGE = 25; // pedidos por chamada; a tela repete a chamada até terminar
const MARKETPLACE_ID = "mercado_livre";

type OrderItem = {
  item: { id: string; title?: string; seller_sku?: string | null; seller_custom_field?: string | null };
  quantity: number;
  unit_price: number;
  sale_fee?: number;
};
type Order = {
  id: number;
  pack_id?: number | null;
  date_created: string;
  shipping?: { id?: number | null };
  order_items: OrderItem[];
  buyer?: { nickname?: string; first_name?: string; last_name?: string };
};

// Importa pedidos pagos do Mercado Livre como vendas. Cada item vira (ou usa) um anúncio; o custo vem do
// produto do armazém ligado ao anúncio e o imposto, do regime do CNPJ do anúncio.
// Pode ser repetido à vontade: cada venda tem um external_id único; repetir só completa dados (estado, produto); o custo e o imposto de vendas já gravadas não mudam.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["pedidos", "anuncios", "inicio", "integracoes"]); if (semAcesso) return semAcesso; }

  try {
    const storeId = user.id;
    const body = await req.json().catch(() => ({}));
    const conn = await getConnection(storeId, body.ml_user_id ? String(body.ml_user_id) : null);
    if (!conn) return NextResponse.json({ error: "Conecte sua conta do Mercado Livre primeiro (Integrações)" }, { status: 400 });
    const token = await getAccessToken(storeId, conn.ml_user_id);
    if (!token) return NextResponse.json({ error: "Conexão com o Mercado Livre expirada" }, { status: 400 });

    const days = Math.min(Math.max(Number(body.days) || 30, 1), 90);
    const offset = Math.max(Number(body.offset) || 0, 0);
    const from = new Date(Date.now() - days * 24 * 3600 * 1000);

    const params = new URLSearchParams({
      seller: String(conn.ml_user_id),
      "order.status": "paid",
      "order.date_created.from": from.toISOString().replace("Z", "-00:00"),
      sort: "date_asc",
      limit: String(PAGE),
      offset: String(offset),
    });
    const data = await mlGet<{ results?: Order[]; paging?: { total?: number } }>(token, `/orders/search?${params}`);
    const orders = data.results ?? [];
    const total = data.paging?.total ?? orders.length;

    const admin = supabaseAdmin();

    // Pedidos cancelados na mesma janela: o que já tinha virado venda sai das vendas e vai para Cancelados (melhor esforço)
    if (offset === 0) {
      try {
        const ids: string[] = [];
        const quando = new Map<string, string>();
        for (let pag = 0; pag < 4; pag++) {
          const pc = new URLSearchParams({
            seller: String(conn.ml_user_id),
            "order.status": "cancelled",
            "order.date_created.from": from.toISOString().replace("Z", "-00:00"),
            sort: "date_asc",
            limit: "50",
            offset: String(pag * 50),
          });
          const r = await mlGet<{ results?: { id: number | string; last_updated?: string; date_closed?: string }[] }>(token, `/orders/search?${pc}`);
          const lista = r.results ?? [];
          lista.forEach((o) => {
            ids.push(String(o.id));
            quando.set(String(o.id), o.last_updated || o.date_closed || "");
          });
          if (lista.length < 50) break;
        }
        if (ids.length) await arquivarCanceladas(admin, storeId, { marketplace: "mercado_livre", pedidos: ids }, "Pedido cancelado no Mercado Livre", { quando });
      } catch (e) {
        console.error("ML cancelados", e);
      }
    }

    // 1) Anúncios: cria os que ainda não existem (ligados ao produto de mesmo SKU e ao CNPJ padrão).
    const itens = new Map<string, OrderItem>();
    orders.forEach((o) => o.order_items.forEach((oi) => itens.set(oi.item.id, oi)));
    const itemIds = Array.from(itens.keys());

    // SKU de cada anúncio: o pedido traz seller_sku ou seller_custom_field; se vier vazio, consulta o anúncio
    // (atributo SELLER_SKU). Sem SKU nenhum, fica em branco.
    const skuDoItem = new Map<string, string>();
    itens.forEach((oi, id) => {
      const v = (oi.item.seller_sku || oi.item.seller_custom_field || "").trim();
      if (v) skuDoItem.set(id, v);
    });
    const semSku = itemIds.filter((id) => !skuDoItem.has(id));
    if (semSku.length) {
      try {
        const corpos = await itensDoML<{ id?: string; seller_custom_field?: string | null; attributes?: { id?: string; value_name?: string | null }[] }>(token, semSku);
        corpos.forEach((b) => {
          if (!b?.id) return;
          const v = (b.seller_custom_field || b.attributes?.find((a) => a.id === "SELLER_SKU")?.value_name || "").trim();
          if (v) skuDoItem.set(b.id, v);
        });
      } catch {
        /* sem SKU: segue sem ele */
      }
    }

    type Anuncio = { id: string; product_id: string | null; company_id: string | null; units: number };
    let anunciosCriados = 0;
    const anuncios = new Map<string, Anuncio>();
    const prodPorItem = new Map<string, string>(); // produto do armazém com o mesmo SKU do item
    const produtos = new Map<string, Product>();
    const empresas = new Map<string, Company>();
    let empresaPadrao: Company | null = null;

    if (itemIds.length) {
      const { data: emps } = await admin.from("companies").select("*").eq("store_id", storeId);
      ((emps ?? []) as Company[]).forEach((c) => {
        empresas.set(c.id, c);
        if (c.is_default) empresaPadrao = c;
      });

      const { data: existentes } = await admin
        .from("listings")
        .select("id, external_id, product_id, company_id, units")
        .eq("store_id", storeId)
        .in("external_id", itemIds);
      (existentes ?? []).forEach((l) =>
        anuncios.set(l.external_id as string, { id: l.id, product_id: l.product_id, company_id: l.company_id, units: Number(l.units) || 1 })
      );

      // Produtos do armazém por SKU (sem diferenciar maiúsculas, acentos nem espaço/hífen: "Água" = "Agua")
      const porSku = new IndiceSku<string>();
      if (itemIds.some((id) => skuDoItem.get(id))) {
        for (let de = 0; ; de += 1000) {
          const { data: prods } = await admin.from("products").select("id, sku, cost_price").eq("store_id", storeId).not("sku", "is", null).order("id").range(de, de + 999);
          (prods ?? []).forEach((p) => porSku.add(String(p.sku ?? ""), p.id as string, Number(p.cost_price) > 0 ? 1 : 0));
          if (!prods || prods.length < 1000) break;
        }
      }
      itemIds.forEach((id) => { const pid = porSku.get(skuDoItem.get(id) || ""); if (pid) prodPorItem.set(id, pid); });
      // Anúncios que já existiam sem produto ligado: liga pelo SKU (assim a venda pega o custo do armazém)
      for (const [id, an] of Array.from(anuncios.entries())) {
        if (an.product_id) continue;
        const pid = porSku.get(skuDoItem.get(id) || "");
        if (!pid) continue;
        const { error } = await admin.from("listings").update({ product_id: pid }).eq("id", an.id).is("product_id", null);
        if (!error) an.product_id = pid;
      }

      const faltam = itemIds.filter((id) => !anuncios.has(id));
      if (faltam.length) {
        const novos = faltam.map((id) => {
          const oi = itens.get(id) as OrderItem;
          return {
            store_id: storeId,
            marketplace_id: MARKETPLACE_ID,
            external_id: id,
            ml_user_id: conn.ml_user_id,
            title: oi.item.title || id,
            price: Number(oi.unit_price) || 0,
            product_id: porSku.get(skuDoItem.get(oi.item.id) || "") || null,
            company_id: conn.company_id ?? (empresaPadrao as Company | null)?.id ?? null,
          };
        });
        const { data: criados, error } = await admin
          .from("listings")
          .upsert(novos, { onConflict: "store_id,external_id", ignoreDuplicates: true })
          .select("id, external_id, product_id, company_id, units");
        if (error) throw new Error(error.message);
        (criados ?? []).forEach((l) =>
          anuncios.set(l.external_id as string, { id: l.id, product_id: l.product_id, company_id: l.company_id, units: Number(l.units) || 1 })
        );
        anunciosCriados = criados?.length ?? 0;
      }

      const prodIds = Array.from(new Set([...Array.from(anuncios.values()).map((a) => a.product_id), ...Array.from(prodPorItem.values())].filter(Boolean))) as string[];
      if (prodIds.length) {
        const { data: prods } = await admin.from("products").select("*").in("id", prodIds);
        ((prods ?? []) as Product[]).forEach((p) => produtos.set(p.id, p));
      }
    }

    // Histórico de custo: cada venda usa o custo vigente na data dela (nunca o custo de hoje, se mudou).
    type CustoHist = { product_id: string; cost_price: number; icms_credit: number; pis_credit: number; cofins_credit: number; valid_from: string };
    const historico = new Map<string, CustoHist[]>();
    {
      const ids = Array.from(produtos.keys());
      if (ids.length) {
        const { data: hs } = await admin.from("product_costs").select("*").in("product_id", ids).order("valid_from", { ascending: true });
        ((hs ?? []) as CustoHist[]).forEach((h) => historico.set(h.product_id, [...(historico.get(h.product_id) ?? []), h]));
      }
    }
    const custoEm = (prod: Product, data: string) => {
      // Linhas de custo zero são "sem custo": não valem como histórico.
      const lista = (historico.get(prod.id) ?? []).filter((h) => Number(h.cost_price) > 0);
      const t = new Date(data).getTime();
      const vigente = [...lista].reverse().find((h) => new Date(h.valid_from).getTime() <= t) ?? lista[0];
      return vigente
        ? { custo: Number(vigente.cost_price), credito: Number(vigente.icms_credit) + Number(vigente.pis_credit) + Number(vigente.cofins_credit) }
        : { custo: Number(prod.cost_price), credito: Number(prod.icms_credit) + Number(prod.pis_credit) + Number(prod.cofins_credit) };
    };

    // 2) Frete que o vendedor paga em cada pedido (melhor esforço: se falhar, fica 0).
    const frete = new Map<number, number>();
    const estado = new Map<number, string>();
    const freteComprador = new Map<number, number>();
    const envios = new Map<string, Envio>(); // situação do envio de cada pedido (aguardando, despachado, entregue...)
    for (let i = 0; i < orders.length; i += 5) {
      await Promise.all(
        orders.slice(i, i + 5).map(async (o) => {
          const shipId = o.shipping?.id;
          if (!shipId) return;
          try {
            const c = await mlGet<{ senders?: { cost?: number }[] }>(token, `/shipments/${shipId}/costs`);
            frete.set(o.id, Number(c.senders?.[0]?.cost) || 0);
          } catch {
            /* mantém 0 */
          }
          try {
            const sh = await mlGet<{
              status?: string;
              substatus?: string | null;
              receiver_address?: { state?: { id?: string; name?: string } };
              shipping_option?: { cost?: number };
            }>(token, `/shipments/${shipId}`);
            freteComprador.set(o.id, Number(sh.shipping_option?.cost) || 0);
            const envio = envioMl(sh.status, sh.substatus);
            if (envio) envios.set(String(o.id), envio);
            const st = sh.receiver_address?.state;
            const uf = (st?.id || "").replace(/^BR-/, "") || st?.name || "";
            if (uf) estado.set(o.id, uf);
          } catch {
            /* estado fica em branco */
          }
        })
      );
    }

    // Pacote: vários pedidos comprados juntos dividem o MESMO envio; o frete conta uma vez só (no pedido de menor número).
    const lideres = new Map<number, number>();
    {
      const packs = Array.from(new Set(orders.map((o) => o.pack_id).filter((x): x is number => !!x)));
      for (const pk of packs) {
        let ids = orders.filter((o) => o.pack_id === pk).map((o) => o.id);
        try {
          const pr = await mlGet<{ orders?: { id: number }[] }>(token, `/packs/${pk}`);
          if (pr.orders?.length) ids = ids.concat(pr.orders.map((x) => Number(x.id)));
        } catch {
          /* usa só os pedidos desta página */
        }
        lideres.set(pk, Math.min(...ids));
      }
    }
    const ehLider = (o: Order) => !o.pack_id || lideres.get(o.pack_id) === o.id;

    // 3) Vendas: uma linha por item do pedido (preço, custo e taxa já multiplicados pela quantidade).
    const vendas = orders.flatMap((o) =>
      o.order_items.map((oi, idx) => {
        const q = Number(oi.quantity) || 1;
        const an = anuncios.get(oi.item.id);
        const prodAn = an?.product_id ? produtos.get(an.product_id) : undefined;
        const histAn = prodAn ? custoEm(prodAn, o.date_created) : { custo: 0, credito: 0 };
        const prodSkuId = prodPorItem.get(oi.item.id);
        const prodSku = prodSkuId && prodSkuId !== prodAn?.id ? produtos.get(prodSkuId) : undefined;
        const histSku = prodSku ? custoEm(prodSku, o.date_created) : { custo: 0, credito: 0 };
        // Usa o produto ligado ao anúncio; se ele não tem custo (ou não existe mais), usa o produto com o mesmo SKU
        const usaSku = !(histAn.custo > 0) && histSku.custo > 0;
        const prod = usaSku ? prodSku : prodAn;
        const unidades = (usaSku ? 1 : an?.units ?? 1) * q;
        const hist = usaSku ? histSku : histAn;
        const custo = hist.custo * unidades;
        const credito = hist.credito * unidades;
        const empresa = (an?.company_id && empresas.get(an.company_id)) || (empresaPadrao as Company | null);
        const preco = (Number(oi.unit_price) || 0) * q;
        const taxa = (Number(oi.sale_fee) || 0) * q;
        const freteVenda = idx === 0 && ehLider(o) ? frete.get(o.id) ?? 0 : 0;
        // O frete pago pelo comprador vai na nota fiscal (o Mercado Livre pede o valor que ele pagou), então, nas vendas a partir
        // de 1º/01/2027, entra na base do imposto. O dinheiro dele vai para o envio, não fica com o vendedor: entra também
        // como custo e só o imposto muda.
        const freteComp = idx === 0 && ehLider(o) ? freteComprador.get(o.id) ?? 0 : 0;
        const freteNaBase = freteNaNotaML(o.date_created) ? freteComp : 0;
        const imposto = empresa
          ? Math.max(0, calcularLucro(preco + freteNaBase, { custo, credito, feePct: 0, feeFixo: taxa, frete: freteVenda + freteNaBase, empresa }).impostos)
          : 0;
        return {
          store_id: storeId,
          product_id: prod?.id ?? null,
          listing_id: an?.id ?? null,
          marketplace_id: MARKETPLACE_ID,
          quantity: q,
          sale_price: preco,
          cost_price: custo,
          fees_total: taxa,
          shipping_cost: freteVenda,
          tax_amount: Math.round(imposto * 100) / 100,
          sold_at: o.date_created,
          external_id: `${o.id}:${oi.item.id}`,
          order_number: String(o.id),
          title: oi.item.title || oi.item.id,
          sku: skuDoItem.get(oi.item.id) || prod?.sku || null,
          buyer_state: estado.get(o.id) ?? null,
          buyer_shipping: freteComp,
          pack_id: o.pack_id ? String(o.pack_id) : null,
          ml_user_id: conn.ml_user_id,
        };
      })
    );

    // Vendas que já têm custo gravado ficam congeladas: só recebem os dados do pedido (produto, estado, conta).
    // Vendas novas, ou ainda sem custo, entram completas.
    let importadas = 0;
    if (vendas.length) {
      const { data: ja } = await admin
        .from("sales")
        .select("id, external_id, cost_price, cost_manual")
        .eq("store_id", storeId)
        .in("external_id", vendas.map((v) => v.external_id));
      const existentes = new Map<string, { id: string; cost_price: number; cost_manual: boolean }>(
        (ja ?? []).map((x) => [x.external_id as string, { id: x.id as string, cost_price: Number(x.cost_price), cost_manual: !!x.cost_manual }])
      );
      const novas = vendas.filter((v) => {
        const e = existentes.get(v.external_id);
        return !e || Number(e.cost_price) === 0;
      });
      const congeladas = vendas.filter((v) => !novas.includes(v));
      if (novas.length) {
        const { data: inseridas, error } = await admin
          .from("sales")
          .upsert(novas, { onConflict: "store_id,external_id" })
          .select("id");
        if (error) throw new Error(error.message);
        importadas = inseridas?.length ?? 0;
      }
      await Promise.all(
        congeladas.map((v) =>
          admin
            .from("sales")
            .update({
              order_number: v.order_number,
              title: v.title,
              ...(v.sku ? { sku: v.sku } : {}),
              buyer_state: v.buyer_state,
              buyer_shipping: v.buyer_shipping,
              ml_user_id: v.ml_user_id,
              listing_id: v.listing_id,
              pack_id: v.pack_id,
              // frete não é custo: sempre corrige o frete; o imposto só em vendas sem custo manual (o custo manual não entra no cálculo daqui)
              shipping_cost: v.shipping_cost,
              ...(existentes.get(v.external_id)?.cost_manual ? {} : { tax_amount: v.tax_amount }),
            })
            .eq("id", (existentes.get(v.external_id) as { id: string }).id)
        )
      );
    }

    const proximo = offset + orders.length;
    await gravarEnvio(admin, storeId, MARKETPLACE_ID, envios);
    // Nome do comprador (nome e sobrenome; sem eles, o apelido no Mercado Livre)
    const clientes = new Map<string, string>();
    orders.forEach((o) => {
      const nome = nomeLegivel([o.buyer?.first_name, o.buyer?.last_name].filter(Boolean).join(" ")) || nomeLegivel(o.buyer?.nickname);
      if (nome) clientes.set(String(o.id), nome);
    });
    await gravarClientes(admin, storeId, MARKETPLACE_ID, clientes);
    const temMais = orders.length > 0 && proximo < total;
    if (!temMais) {
      await admin
        .from("ml_connections")
        .update({ last_synced_at: new Date().toISOString() })
        .eq("store_id", storeId)
        .eq("ml_user_id", conn.ml_user_id);
      try {
        await atualizarFretes(storeId);
      } catch {
        /* o frete dos anúncios é só uma estimativa; não derruba a sincronização */
      }
    }

    return NextResponse.json({
      processed: orders.length,
      imported: importadas,
      listings_created: anunciosCriados,
      total,
      next_offset: proximo,
      has_more: temMais,
    });
  } catch (e) {
    console.error(e);
    const msg = e instanceof Error ? e.message : "Erro ao sincronizar";
    if (/UNAUTHORIZED|forbidden/i.test(msg)) {
      return NextResponse.json(
        {
          error:
            "O Mercado Livre negou o acesso aos pedidos. No DevCenter do seu aplicativo, em Permissões, ative a leitura de \"Vendas e envios\" (pedidos) e depois desconecte e conecte a conta de novo. (" + msg + ")",
        },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
