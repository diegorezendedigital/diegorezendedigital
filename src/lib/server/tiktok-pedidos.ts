import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import { calcularLucro } from "@/lib/pricing";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";
import type { Company, Product } from "@/lib/types";
import { IndiceSku } from "@/lib/sku";
import { criadorConfirmado } from "@/lib/criador";
import { arquivarCanceladas } from "@/lib/server/vendas-canceladas";
import { gravarEnvio } from "@/lib/server/status-envio";
import { gravarClientes, nomeLegivel } from "@/lib/server/nota-vendas";
import { envioTikTok } from "@/lib/envio";
import type { Envio } from "@/lib/envio";

// Importação (somente leitura) dos pedidos da TikTok Shop como vendas, no mesmo molde da Shopee:
// uma linha por produto do pedido; custo do produto do armazém ligado ao anúncio (na data da venda);
// imposto pelo regime do CNPJ do anúncio; taxas e frete do extrato financeiro da TikTok quando existe
// (real, depois da liquidação, ou estimado) e, sem extrato, pela tabela de taxas da TikTok Shop.

export const MARKETPLACE_TT = "tiktok_shop";
type Admin = ReturnType<typeof supabaseAdmin>;

export type ItemTT = {
  id?: string;
  sku_id?: string;
  product_id?: string;
  product_name?: string;
  sku_name?: string;
  seller_sku?: string;
  sale_price?: string;
  original_price?: string;
  seller_discount?: string;
  platform_discount?: string;
  display_status?: string;
  is_gift?: boolean;
};
export type EnderecoTT = {
  region_code?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  district_info?: { address_level?: string; address_level_name?: string; address_name?: string; iso_code?: string }[];
};
export type PedidoTT = {
  id: string;
  status?: string;
  create_time?: number;
  update_time?: number;
  is_sample_order?: boolean;
  line_items?: ItemTT[];
  payment?: { shipping_fee?: string; total_amount?: string };
  recipient_address?: EnderecoTT;
};
export type Financeiro = { taxas: number; frete: number; real: boolean; afiliado?: number };
export type ResultadoImportacao = { processed: number; imported: number; listings_created: number; removed: number };

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const arredonda = (v: number) => Math.round(v * 100) / 100;
const status = (p: PedidoTT) => String(p.status ?? "").toUpperCase();
const semAcento = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// ---------- Pedido -> linhas de venda ----------

export type LinhaItem = { chave: string; produtoId: string; nome: string; sku: string; qtd: number; preco: number; fiscal: number };

// A TikTok manda um item de linha por UNIDADE. Agrupa por SKU: quantidade = número de unidades;
// preço = o que o vendedor recebe pelas unidades (preço original menos o desconto do vendedor; o desconto da plataforma
// é pago pela TikTok e não reduz a receita do vendedor). Brindes e itens cancelados ficam de fora.
export function agruparItens(p: PedidoTT): LinhaItem[] {
  const mapa = new Map<string, LinhaItem>();
  const amostra = !!p.is_sample_order; // amostra enviada pelo vendedor: sem receita (R$ 0), só o custo da peça
  for (const it of p.line_items ?? []) {
    if (it.is_gift && !amostra) continue;
    if (String(it.display_status ?? "").toUpperCase() === "CANCELLED") continue;
    const sku = String(it.sku_id ?? "").trim();
    if (!sku) continue;
    const original = n(it.original_price);
    const unit = amostra ? 0 : original > 0 ? Math.max(original - n(it.seller_discount), 0) : n(it.sale_price);
    const fiscal = original > 0 ? original : n(it.sale_price); // valor de tabela da peça: é o que a nota fiscal da amostra leva
    const variacao = String(it.sku_name ?? "").trim();
    const nome = [String(it.product_name ?? "").trim(), variacao && semAcento(variacao) !== "default" ? variacao : ""].filter(Boolean).join(" - ") || sku;
    const atual = mapa.get(sku);
    if (atual) {
      atual.qtd += 1;
      atual.preco += unit;
      atual.fiscal += fiscal;
    } else mapa.set(sku, { chave: sku, produtoId: String(it.product_id ?? ""), nome, sku: String(it.seller_sku ?? "").trim(), qtd: 1, preco: unit, fiscal });
  }
  return Array.from(mapa.values());
}

// Pedido pago e não cancelado com pelo menos um item. Amostra (pedido de R$ 0 enviado a criadores) entra como venda de valor zero, para o custo da peça aparecer como prejuízo.
export const ehAmostra = (p: PedidoTT) => !!p.is_sample_order;
export const contaComoVenda = (p: PedidoTT) => status(p) !== "CANCELLED" && (ehAmostra(p) || status(p) !== "UNPAID") && agruparItens(p).length > 0;

const UF_POR_NOME: Record<string, string> = {
  acre: "AC", alagoas: "AL", amapa: "AP", amazonas: "AM", bahia: "BA", ceara: "CE", "distrito federal": "DF", "espirito santo": "ES", goias: "GO",
  maranhao: "MA", "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", para: "PA", paraiba: "PB", parana: "PR", pernambuco: "PE",
  piaui: "PI", "rio de janeiro": "RJ", "rio grande do norte": "RN", "rio grande do sul": "RS", rondonia: "RO", roraima: "RR", "santa catarina": "SC",
  "sao paulo": "SP", sergipe: "SE", tocantins: "TO",
};
const UFS = new Set(Object.values(UF_POR_NOME));

// Estado (UF) do comprador: nível L1 do endereço. Só guarda a UF, nunca nome, telefone, CPF nem endereço.
export function ufDoEndereco(e: EnderecoTT | undefined): string | null {
  const niveis = e?.district_info ?? [];
  const estado = niveis.find((d) => d.address_level === "L1") ?? niveis.find((d) => /^(state|estado)$/i.test(String(d.address_level_name ?? "")));
  if (!estado) return null;
  const iso = String(estado.iso_code ?? "").toUpperCase().replace(/^BR-?/, "");
  if (UFS.has(iso)) return iso;
  const nome = semAcento(estado.address_name);
  if (UF_POR_NOME[nome]) return UF_POR_NOME[nome];
  const sigla = String(estado.address_name ?? "").toUpperCase().trim();
  return UFS.has(sigla) ? sigla : null;
}

// ---------- Chamadas à API da TikTok Shop ----------

export async function listarPedidosTT(
  token: string,
  cipher: string | null,
  o: { de: number; ate?: number; campo: "create_time" | "update_time"; pageToken?: string; pageSize?: number }
): Promise<{ pedidos: PedidoTT[]; proximo: string; total: number }> {
  const corpo: Record<string, number> = { [`${o.campo}_ge`]: o.de };
  if (o.ate) corpo[`${o.campo}_lt`] = o.ate;
  const d = await ttsRequest<{ orders?: PedidoTT[]; next_page_token?: string; total_count?: number }>("POST", "/order/202309/orders/search", token, {
    query: { page_size: o.pageSize ?? 50, sort_field: o.campo, sort_order: "ASC", ...(o.pageToken ? { page_token: o.pageToken } : {}) },
    body: corpo,
    shopCipher: cipher,
  });
  return { pedidos: d.orders ?? [], proximo: d.next_page_token ?? "", total: n(d.total_count) };
}

// Detalhe de até 50 pedidos por chamada
export async function detalhesPedidosTT(token: string, cipher: string | null, ids: string[]): Promise<PedidoTT[]> {
  const saida: PedidoTT[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const d = await ttsRequest<{ orders?: PedidoTT[] }>("GET", "/order/202507/orders", token, { query: { ids: ids.slice(i, i + 50).join(",") }, shopCipher: cipher });
    saida.push(...(d.orders ?? []));
  }
  return saida;
}

// A lista já pode trazer os itens; quando não traz, busca o detalhe
async function completarPedidos(token: string, cipher: string | null, lista: PedidoTT[]): Promise<PedidoTT[]> {
  const faltam = lista.filter((p) => !Array.isArray(p.line_items)).map((p) => p.id);
  if (!faltam.length) return lista;
  const det = new Map((await detalhesPedidosTT(token, cipher, faltam)).map((p) => [p.id, p]));
  return lista.map((p) => det.get(p.id) ?? p);
}

// De onde veio a venda, quando o pedido da TikTok informa (campos de LIVE ou de criador). Sem o campo, devolve vazio.
export function origemDoPedido(p: PedidoTT): { origem: string; criador: string } {
  let live = false;
  let criador = "";
  const andar = (v: unknown, nivel: number) => {
    if (!v || typeof v !== "object" || nivel > 3) return;
    if (Array.isArray(v)) return v.slice(0, 5).forEach((x) => andar(x, nivel + 1));
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (/(^|_)live(_|$)|livestream|live_room/i.test(k) && (x === true || (typeof x === "string" && x !== "" && x !== "0" && x.toLowerCase() !== "false") || (typeof x === "number" && x !== 0))) live = true;
      if (!criador && typeof x === "string" && x && /(creator|affiliate).*(username|nickname|handle|name)/i.test(k)) criador = x;
      if (x && typeof x === "object") andar(x, nivel + 1);
    }
  };
  andar(p, 0);
  return { origem: live ? "live" : criador ? "afiliado" : "", criador };
}

// ---------- Extrato financeiro (taxas e frete) ----------

// A TikTok define repasse = receita - frete - taxas (valores positivos). Se vier com os custos negativos, vale receita + frete + taxas.
// Só aceita o extrato quando a conta fecha em um dos dois sinais; senão devolve null e o pedido usa a tabela de taxas.
export function custosDoExtrato(e: { receita: unknown; frete: unknown; taxas: unknown; repasse: unknown; ajuste?: unknown }): { taxas: number; frete: number } | null {
  const vazio = (v: unknown) => v === undefined || v === null || v === "";
  if (vazio(e.receita) || vazio(e.frete) || vazio(e.taxas) || vazio(e.repasse)) return null;
  const r = Number(e.receita), s = Number(e.frete), f = Number(e.taxas), t = Number(e.repasse), a = vazio(e.ajuste) ? 0 : Number(e.ajuste);
  if (![r, s, f, t, a].every(Number.isFinite)) return null;
  const tol = 0.02;
  if (Math.abs(r - s - f - a - t) <= tol || Math.abs(r - s - f - t) <= tol) return { taxas: f, frete: s };
  if (Math.abs(r + s + f - a - t) <= tol || Math.abs(r + s + f - t) <= tol) return { taxas: -f, frete: -s };
  return null;
}
// Quando as parcelas não fecham (ex.: a comissão do afiliado fica fora de "taxas"), vale o repasse que a própria TikTok informa:
// tudo o que não chegou ao vendedor (receita − repasse − frete) é custo da venda, inclusive a comissão do afiliado.
function custosPeloRepasse(receita: unknown, frete: unknown, repasse: unknown): { taxas: number; frete: number } | null {
  if (receita === undefined || receita === null || receita === "" || repasse === undefined || repasse === null || repasse === "") return null;
  const r = Number(receita), t = Number(repasse), s = frete === undefined || frete === null || frete === "" ? 0 : Number(frete);
  if (![r, t, s].every(Number.isFinite) || r <= 0 || t > r) return null;
  const f = r - t - Math.abs(s);
  return f >= 0 ? { taxas: f, frete: Math.abs(s) } : null;
}
const comoFinanceiro = (c: { taxas: number; frete: number }, real: boolean, afiliado = 0): Financeiro => ({ taxas: Math.max(0, c.taxas), frete: Math.max(0, c.frete), real, ...(afiliado > 0 ? { afiliado } : {}) });

// Campos reais da TikTok (conferidos): fee_tax_breakdown.fee.affiliate_commission_amount (+ affiliate_partner_commission_amount e
// affiliate_ads_commission_amount). Os campos "..._before_pit_...", deposit e release repetem o mesmo valor e ficam de fora.
// Comissão paga ao afiliado/criador dentro das taxas do extrato. A TikTok põe o detalhe das taxas em objetos aninhados e o nome muda
// entre versões da API; soma os valores numéricos cujo nome fala de comissão e de afiliado/criador (sem contar o objeto pai duas vezes).
export function comissaoAfiliadoDoExtrato(reg: unknown, nivel = 0): number {
  if (!reg || typeof reg !== "object" || nivel > 5) return 0;
  if (Array.isArray(reg)) return reg.reduce((a: number, x) => a + comissaoAfiliadoDoExtrato(x, nivel + 1), 0);
  let total = 0;
  for (const [k, v] of Object.entries(reg as Record<string, unknown>)) {
    if (v && typeof v === "object") total += comissaoAfiliadoDoExtrato(v, nivel + 1);
    else if (/(affiliate|creator)/i.test(k) && /commission/i.test(k) && !/(rate|percent|ratio|before_pit|deposit|release|withheld|pit_)/i.test(k)) total += Math.abs(n(v));
  }
  return arredonda(total);
}

type Reg = Record<string, unknown>;
// Procura em qualquer lugar da resposta os registros (objetos) que têm o campo indicado: a TikTok muda o nome da lista de uma
// versão da API para outra. Quando acha o registro, não olha dentro dele (evita contar duas vezes os itens do pedido).
export function registrosCom(v: unknown, campo: string, nivel = 0): Reg[] {
  if (!v || typeof v !== "object" || nivel > 4) return [];
  if (Array.isArray(v)) return v.flatMap((x) => registrosCom(x, campo, nivel + 1));
  const o = v as Reg;
  if (campo in o) return [o];
  return Object.values(o).flatMap((x) => registrosCom(x, campo, nivel + 1));
}

// Pedidos ainda não liquidados: valores estimados pela TikTok (mudam até a liquidação)
async function naoLiquidados(token: string, cipher: string | null, de: number, ate: number): Promise<Map<string, Financeiro>> {
  const mapa = new Map<string, Financeiro>();
  let pageToken = "";
  for (let pagina = 0; pagina < 6; pagina++) {
    const d = await ttsRequest<Reg & { next_page_token?: string }>("GET", "/finance/202507/orders/unsettled", token, {
      query: { page_size: 100, sort_field: "order_create_time", sort_order: "ASC", search_time_ge: de, search_time_lt: ate, ...(pageToken ? { page_token: pageToken } : {}) },
      shopCipher: cipher,
    });
    for (const t of registrosCom(d, "est_settlement_amount")) {
      if (!t.order_id) continue;
      const c = custosDoExtrato({ receita: t.est_revenue_amount, frete: t.est_shipping_cost_amount, taxas: t.est_fee_tax_amount, repasse: t.est_settlement_amount, ajuste: t.est_adjustment_amount }) ?? custosPeloRepasse(t.est_revenue_amount, t.est_shipping_cost_amount, t.est_settlement_amount);
      if (c) mapa.set(String(t.order_id), comoFinanceiro(c, false, comissaoAfiliadoDoExtrato(t)));
    }
    pageToken = d.next_page_token ?? "";
    if (!pageToken) break;
  }
  return mapa;
}

// Extrato final de um pedido já liquidado (soma os lançamentos do pedido, se houver mais de um)
async function extratoPedido(token: string, cipher: string | null, pedidoId: string): Promise<Financeiro | null> {
  const d = await ttsRequest<Reg>("GET", `/finance/202501/orders/${encodeURIComponent(pedidoId)}/statement_transactions`, token, { shopCipher: cipher });
  const regs = registrosCom(d, "settlement_amount").filter((x) => "revenue_amount" in x);
  if (!regs.length) return null;
  const soma = (k: string[]) => regs.reduce((a, r) => a + n(r[k.find((c) => c in r) ?? k[0]]), 0);
  // Extrato vazio (pedido ainda sem liquidação volta tudo zero): não serve, fica o estimado ou a tabela
  if (soma(["revenue_amount"]) === 0 && soma(["settlement_amount"]) === 0) return null;
  const c = custosDoExtrato({ receita: soma(["revenue_amount"]), frete: soma(["shipping_cost_amount"]), taxas: soma(["fee_and_tax_amount", "fee_tax_amount"]), repasse: soma(["settlement_amount"]) });
  return c ? comoFinanceiro(c, true, regs.reduce((a, r) => a + comissaoAfiliadoDoExtrato(r), 0)) : null;
}

// Melhor esforço: qualquer falha (permissão, pedido sem extrato, formato novo) deixa o pedido na tabela de taxas.
export async function financeiroTT(token: string, cipher: string | null, pedidos: PedidoTT[]): Promise<Map<string, Financeiro>> {
  const mapa = new Map<string, Financeiro>();
  const alvo = pedidos.filter(contaComoVenda);
  if (!alvo.length) return mapa;
  const tempos = alvo.map((p) => n(p.create_time)).filter((t) => t > 0);
  if (tempos.length) {
    try {
      (await naoLiquidados(token, cipher, Math.min(...tempos), Math.max(...tempos) + 1)).forEach((v, k) => mapa.set(k, v));
    } catch {
      /* sem acesso ao extrato estimado */
    }
  }
  const liquidaveis = alvo.filter((p) => !mapa.has(p.id) && (status(p) === "DELIVERED" || status(p) === "COMPLETED")).slice(0, 60);
  for (let i = 0; i < liquidaveis.length; i += 6) {
    await Promise.all(
      liquidaveis.slice(i, i + 6).map(async (p) => {
        try {
          const e = await extratoPedido(token, cipher, p.id);
          if (e) mapa.set(p.id, e);
        } catch {
          /* ainda sem extrato: usa a tabela de taxas */
        }
      })
    );
  }
  return mapa;
}

// ---------- Gravação no banco ----------

// A tabela de marketplaces precisa ter a TikTok Shop (anúncios e vendas apontam para ela). O servidor cria sozinho, sem sobrescrever.
export async function garantirMarketplaceTT(admin: Admin) {
  await admin.from("marketplaces").upsert({ id: MARKETPLACE_TT, name: "TikTok Shop", commission_percent: 6, fixed_fee: 6, extra_percent: 6 }, { onConflict: "id", ignoreDuplicates: true });
}

export async function importarPedidosTT(admin: Admin, storeId: string, shopId: string, pedidos: PedidoTT[], fin: Map<string, Financeiro>): Promise<ResultadoImportacao> {
  await garantirMarketplaceTT(admin);
  const validos = pedidos.filter(contaComoVenda);

  // Empresa (CNPJ), anúncios e produtos
  const { data: emps } = await admin.from("companies").select("*").eq("store_id", storeId);
  const empresas = new Map<string, Company>();
  let empresaPadrao: Company | null = null;
  ((emps ?? []) as Company[]).forEach((c) => {
    empresas.set(c.id, c);
    if (c.is_default) empresaPadrao = c;
  });
  const { data: conn } = await admin.from("tiktok_connections").select("company_id").eq("store_id", storeId).eq("shop_id", shopId).maybeSingle();
  const empresaDaLoja = (conn?.company_id as string | null) ?? (empresaPadrao as Company | null)?.id ?? null;

  const itens = new Map<string, LinhaItem>();
  validos.forEach((p) => agruparItens(p).forEach((l) => itens.set(l.chave, itens.get(l.chave) ?? l)));
  const chaves = Array.from(itens.keys());

  type Anuncio = { id: string; product_id: string | null; company_id: string | null; units: number };
  const anuncios = new Map<string, Anuncio>();
  const comoAnuncio = (l: { id: string; product_id: string | null; company_id: string | null; units: unknown }): Anuncio => ({ id: l.id, product_id: l.product_id, company_id: l.company_id, units: Number(l.units) || 1 });
  if (chaves.length) {
    const { data: existentes } = await admin.from("listings").select("id, external_id, product_id, company_id, units").eq("store_id", storeId).in("external_id", chaves);
    (existentes ?? []).forEach((l) => anuncios.set(l.external_id as string, comoAnuncio(l)));
  }

  // Produtos do armazém por SKU (sem diferenciar maiúsculas, acentos nem espaço/hífen)
  const porSku = new IndiceSku<string>();
  if (Array.from(itens.values()).some((i) => i.sku)) {
    for (let de = 0; ; de += 1000) {
      const { data: prods } = await admin.from("products").select("id, sku, cost_price").eq("store_id", storeId).not("sku", "is", null).order("id").range(de, de + 999);
      (prods ?? []).forEach((p) => porSku.add(String(p.sku ?? ""), p.id as string, Number(p.cost_price) > 0 ? 1 : 0));
      if (!prods || prods.length < 1000) break;
    }
  }

  // Anúncios que existiam sem produto ligado: liga pelo SKU do pedido
  for (const [c, an] of Array.from(anuncios.entries())) {
    if (an.product_id) continue;
    const pid = porSku.get(itens.get(c)!.sku);
    if (!pid) continue;
    const { error } = await admin.from("listings").update({ product_id: pid }).eq("id", an.id).is("product_id", null);
    if (!error) an.product_id = pid;
  }
  const prodPorChave = new Map<string, string>();
  chaves.forEach((c) => {
    const pid = porSku.get(itens.get(c)!.sku);
    if (pid) prodPorChave.set(c, pid);
  });

  let anunciosCriados = 0;
  const faltam = chaves.filter((c) => !anuncios.has(c));
  if (faltam.length) {
    const novos = faltam.map((c) => {
      const i = itens.get(c)!;
      return {
        store_id: storeId,
        marketplace_id: MARKETPLACE_TT,
        external_id: c,
        ml_user_id: shopId,
        title: i.nome,
        price: arredonda(i.preco / Math.max(i.qtd, 1)),
        ...(i.sku ? { sku: i.sku } : {}),
        product_id: porSku.get(i.sku) ?? null,
        company_id: empresaDaLoja,
      };
    });
    const { data: criados, error } = await admin.from("listings").upsert(novos, { onConflict: "store_id,external_id", ignoreDuplicates: true }).select("id, external_id, product_id, company_id, units");
    if (error) throw new Error(error.message);
    (criados ?? []).forEach((l) => anuncios.set(l.external_id as string, comoAnuncio(l)));
    anunciosCriados = criados?.length ?? 0;
  }

  const produtos = new Map<string, Product>();
  const prodIds = Array.from(new Set([...Array.from(anuncios.values()).map((a) => a.product_id), ...Array.from(prodPorChave.values())].filter(Boolean))) as string[];
  if (prodIds.length) {
    const { data: prods } = await admin.from("products").select("*").in("id", prodIds);
    ((prods ?? []) as Product[]).forEach((p) => produtos.set(p.id, p));
  }
  type CustoHist = { product_id: string; cost_price: number; icms_credit: number; pis_credit: number; cofins_credit: number; valid_from: string };
  const historico = new Map<string, CustoHist[]>();
  if (prodIds.length) {
    const { data: hs } = await admin.from("product_costs").select("*").in("product_id", prodIds).order("valid_from", { ascending: true });
    ((hs ?? []) as CustoHist[]).forEach((h) => historico.set(h.product_id, [...(historico.get(h.product_id) ?? []), h]));
  }
  const custoEm = (prod: Product, data: string) => {
    const l = (historico.get(prod.id) ?? []).filter((h) => Number(h.cost_price) > 0);
    const t = new Date(data).getTime();
    const vigente = [...l].reverse().find((h) => new Date(h.valid_from).getTime() <= t) ?? l[0];
    return vigente
      ? { custo: Number(vigente.cost_price), credito: Number(vigente.icms_credit) + Number(vigente.pis_credit) + Number(vigente.cofins_credit) }
      : { custo: Number(prod.cost_price), credito: Number(prod.icms_credit) + Number(prod.pis_credit) + Number(prod.cofins_credit) };
  };

  const canal = CANAIS.find((c) => c.id === MARKETPLACE_TT)!;
  // A parte fixa da taxa só é gravada se a coluna já existir no banco (migração 20261203)
  const temColunaFixa = !(await admin.from("sales").select("fees_fixed").limit(1)).error;
  // Colunas de afiliado (migração 20261216): só grava se já existirem
  const temAfiliado = !(await admin.from("sales").select("affiliate_fee").limit(1)).error;
  const vendas = validos.flatMap((p) => {
    const linhas = agruparItens(p);
    const soldAt = new Date(n(p.create_time) * 1000).toISOString();
    const totalPedido = linhas.reduce((a, l) => a + l.preco, 0) || 1;
    const f = fin.get(p.id);
    const uf = ufDoEndereco(p.recipient_address);
    const freteComprador = n(p.payment?.shipping_fee);
    const orig = origemDoPedido(p);
    const amostra = ehAmostra(p);
    return linhas.map((it, idx) => {
      const q = it.qtd;
      const preco = it.preco;
      const an = anuncios.get(it.chave);
      const prodAn = an?.product_id ? produtos.get(an.product_id) : undefined;
      const histAn = prodAn ? custoEm(prodAn, soldAt) : { custo: 0, credito: 0 };
      const prodSkuId = prodPorChave.get(it.chave);
      const prodSku = prodSkuId && prodSkuId !== prodAn?.id ? produtos.get(prodSkuId) : undefined;
      const histSku = prodSku ? custoEm(prodSku, soldAt) : { custo: 0, credito: 0 };
      // Usa o produto ligado ao anúncio; se ele não tem custo (ou não existe mais), usa o produto com o mesmo SKU
      const usaSku = !(histAn.custo > 0) && histSku.custo > 0;
      const prod = usaSku ? prodSku : prodAn;
      const unidades = (usaSku ? 1 : an?.units ?? 1) * q;
      const hist = usaSku ? histSku : histAn;
      const custo = hist.custo * unidades;
      const credito = hist.credito * unidades;
      const empresa = (an?.company_id && empresas.get(an.company_id)) || (empresaPadrao as Company | null);
      const unit = preco / q;
      const faixa = faixaDoPreco(canal, unit);
      const fixaTabela = (faixa.fixa === "metade" ? unit / 2 : faixa.fixa) * q;
      // Taxas do pedido: do extrato quando existe; senão, pela tabela (comissão da faixa + programa de frete grátis + tarifa por item)
      const taxa = amostra ? 0 : f ? (f.taxas * preco) / totalPedido : (preco * (faixa.comissao + (canal.extraPct ?? 0))) / 100 + fixaTabela;
      const taxaFixa = Math.min(taxa, fixaTabela);
      const freteVenda = idx === 0 && f ? f.frete : 0;
      // Amostra sai com nota fiscal de venda pelo valor de tabela da peça: o imposto (Simples/DAS) incide sobre esse valor, mesmo com a venda em R$ 0
      const baseImposto = amostra ? it.fiscal : preco;
      const imposto = empresa ? Math.max(0, calcularLucro(baseImposto, { custo, credito, feePct: 0, feeFixo: taxa, frete: freteVenda, empresa }).impostos) : 0;
      return {
        store_id: storeId,
        product_id: prod?.id ?? null,
        listing_id: an?.id ?? null,
        marketplace_id: MARKETPLACE_TT,
        quantity: q,
        sale_price: arredonda(preco),
        cost_price: custo,
        fees_total: arredonda(taxa),
        ...(temColunaFixa ? { fees_fixed: arredonda(taxaFixa) } : {}),
        ...(temAfiliado
          ? {
              affiliate_fee: f?.afiliado && !amostra ? arredonda(Math.min(taxa, (f.afiliado * preco) / totalPedido)) : 0,
              affiliate_percent: f?.afiliado && preco > 0 ? arredonda((Math.min(taxa, (f.afiliado * preco) / totalPedido) / preco) * 100) : null,
              sale_origin: amostra ? "amostra" : orig.origem || (f?.afiliado ? "afiliado" : null),
              affiliate_handle: orig.criador || null,
            }
          : {}),
        shipping_cost: arredonda(freteVenda),
        tax_amount: arredonda(imposto),
        sold_at: soldAt,
        external_id: `${p.id}:${it.chave}`,
        order_number: p.id,
        title: it.nome,
        sku: it.sku || prod?.sku || null,
        buyer_state: uf,
        buyer_shipping: idx === 0 ? freteComprador : 0,
        pack_id: null,
        ml_user_id: shopId,
      };
    });
  });

  // Vendas que já têm custo ficam congeladas (só recebem dados do pedido, taxas e frete); as novas entram completas.
  let importadas = 0;
  if (vendas.length) {
    const { data: ja } = await admin
      .from("sales")
      .select(temAfiliado ? "id, external_id, cost_price, cost_manual, sale_origin, affiliate_handle" : "id, external_id, cost_price, cost_manual")
      .eq("store_id", storeId)
      .in("external_id", vendas.map((v) => v.external_id));
    const jaMap = new Map<string, { id: string; cost_price: number; cost_manual: boolean; sale_origin: string | null; affiliate_handle: string | null }>(
      ((ja ?? []) as unknown as Record<string, unknown>[]).map((x) => [
        x.external_id as string,
        { id: x.id as string, cost_price: Number(x.cost_price), cost_manual: !!x.cost_manual, sale_origin: (x.sale_origin as string | null) ?? null, affiliate_handle: (x.affiliate_handle as string | null) ?? null },
      ])
    );
    // O criador (@) e a origem exata (vídeo/LIVE) são descobertos depois pelo cruzamento com os relatórios da TikTok (lib/server/tiktok-criadores):
    // uma nova importação do mesmo pedido não pode apagar o que já foi descoberto.
    if (temAfiliado) {
      for (const v of vendas) {
        const e = jaMap.get(v.external_id);
        const vv = v as { affiliate_handle?: string | null; sale_origin?: string | null };
        if (!e) continue;
        // @ confirmado pela TikTok (lista oficial ou arquivo do Seller Center) e a origem dele valem mais que qualquer coisa que a importação deduza
        const confirmado = criadorConfirmado(e.affiliate_handle);
        if (e.affiliate_handle && (!vv.affiliate_handle || confirmado)) vv.affiliate_handle = e.affiliate_handle;
        if (e.sale_origin && e.sale_origin !== "afiliado" && e.sale_origin !== "amostra" && (!vv.sale_origin || vv.sale_origin === "afiliado" || confirmado)) vv.sale_origin = e.sale_origin;
      }
    }
    const novas = vendas.filter((v) => {
      const e = jaMap.get(v.external_id);
      return !e || e.cost_price === 0;
    });
    const congeladas = vendas.filter((v) => !novas.includes(v));
    if (novas.length) {
      const { data: ins, error } = await admin.from("sales").upsert(novas, { onConflict: "store_id,external_id" }).select("id");
      if (error) throw new Error(error.message);
      importadas = ins?.length ?? 0;
    }
    await Promise.all(
      congeladas.map((v) =>
        admin
          .from("sales")
          .update({
            order_number: v.order_number,
            title: v.title,
            ...(v.sku ? { sku: v.sku } : {}),
            ...(v.buyer_state ? { buyer_state: v.buyer_state } : {}),
            buyer_shipping: v.buyer_shipping,
            ml_user_id: v.ml_user_id,
            listing_id: v.listing_id,
            fees_total: v.fees_total,
            ...(temColunaFixa ? { fees_fixed: (v as { fees_fixed?: number }).fees_fixed ?? 0 } : {}),
            ...(temAfiliado
              ? {
                  affiliate_fee: (v as { affiliate_fee?: number }).affiliate_fee ?? 0,
                  affiliate_percent: (v as { affiliate_percent?: number | null }).affiliate_percent ?? null,
                  sale_origin: (v as { sale_origin?: string | null }).sale_origin ?? null,
                  affiliate_handle: (v as { affiliate_handle?: string | null }).affiliate_handle ?? null,
                }
              : {}),
            shipping_cost: v.shipping_cost,
            ...(jaMap.get(v.external_id)?.cost_manual ? {} : { tax_amount: v.tax_amount }),
          })
          .eq("id", (jaMap.get(v.external_id) as { id: string }).id)
      )
    );
  }

  // Mudança de status: pedido cancelado (ou com todos os itens cancelados) deixa de ser venda, e item cancelado de um pedido
  // que continua sai das vendas dele. Pedido não pago não mexe em nada.
  const mantem = new Set(vendas.map((v) => v.external_id));
  const conferir = pedidos
    .filter((p) => (ehAmostra(p) || status(p) !== "UNPAID") && (status(p) === "CANCELLED" || (Array.isArray(p.line_items) && p.line_items.length > 0)))
    .map((p) => p.id);
  let removidas = 0;
  if (conferir.length) {
    const { data: atuais } = await admin.from("sales").select("id, external_id, order_number").eq("store_id", storeId).eq("marketplace_id", MARKETPLACE_TT).in("order_number", conferir);
    const sobras = (atuais ?? []).filter((x: { external_id: string }) => !mantem.has(x.external_id as string));
    if (sobras.length) {
      // Vai para Cancelados: pedido inteiro cancelado ou item cancelado de um pedido que continua
      const cancelados = new Map(pedidos.filter((p) => status(p) === "CANCELLED").map((p) => [String(p.id), p.update_time ? new Date(n(p.update_time) * 1000).toISOString() : ""]));
      const doPedido = sobras.filter((x: { order_number: string }) => cancelados.has(String(x.order_number))).map((x: { id: string }) => x.id as string);
      const deItem = sobras.filter((x: { order_number: string }) => !cancelados.has(String(x.order_number))).map((x: { id: string }) => x.id as string);
      removidas += await arquivarCanceladas(admin, storeId, { marketplace: MARKETPLACE_TT, ids: doPedido }, "Pedido cancelado na TikTok Shop", { apagarSemTabela: true, quando: cancelados });
      removidas += await arquivarCanceladas(admin, storeId, { marketplace: MARKETPLACE_TT, ids: deItem }, "Item cancelado no pedido da TikTok Shop", { apagarSemTabela: true });
    }
  }

  // Situação de envio de cada pedido (aguardando envio, despachado, entregue...)
  const envios = new Map<string, Envio>();
  pedidos.forEach((p) => {
    const e = envioTikTok(status(p));
    if (e) envios.set(String(p.id), e);
  });
  await gravarEnvio(admin, storeId, MARKETPLACE_TT, envios);
  // Nome do cliente: o do destinatário (quando a TikTok não mascara)
  const clientes = new Map<string, string>();
  pedidos.forEach((p) => {
    const e = p.recipient_address;
    const nome = nomeLegivel(e?.name) || nomeLegivel([e?.first_name, e?.last_name].filter(Boolean).join(" "));
    if (nome) clientes.set(String(p.id), nome);
  });
  await gravarClientes(admin, storeId, MARKETPLACE_TT, clientes);

  return { processed: validos.length, imported: importadas, listings_created: anunciosCriados, removed: removidas };
}

// ---------- Rotinas completas (usadas pela tela, pelo aviso de pedido e pela recuperação diária) ----------

export class SemConexaoTT extends Error {}

export type OpcoesSync = {
  ids?: string[]; // pedidos específicos (aviso da TikTok)
  de?: number; // período (segundos desde 1970)
  ate?: number;
  campo?: "create_time" | "update_time";
  pageToken?: string;
};
type Acesso = { token: string; cipher: string | null };

async function acessoDaLoja(storeId: string, shopId: string): Promise<Acesso> {
  const acesso = await tokenTikTok(storeId, shopId);
  if (!acesso) throw new SemConexaoTT("Conecte sua loja da TikTok Shop primeiro (Integrações)");
  return acesso;
}

// Uma página de pedidos (ou os pedidos pedidos pelo aviso), já importada
async function importarPagina(acesso: Acesso, storeId: string, shopId: string, o: OpcoesSync): Promise<ResultadoImportacao & { cursor: string; total: number; listados: number }> {
  let pedidos: PedidoTT[];
  let cursor = "";
  let total = 0;
  if (o.ids?.length) {
    pedidos = await detalhesPedidosTT(acesso.token, acesso.cipher, o.ids);
    total = pedidos.length;
  } else {
    const l = await listarPedidosTT(acesso.token, acesso.cipher, { de: o.de ?? Math.floor(Date.now() / 1000) - 30 * 86400, ate: o.ate, campo: o.campo ?? "create_time", pageToken: o.pageToken });
    pedidos = await completarPedidos(acesso.token, acesso.cipher, l.pedidos);
    cursor = l.proximo;
    total = l.total;
  }
  const fin = await financeiroTT(acesso.token, acesso.cipher, pedidos);
  const r = await importarPedidosTT(supabaseAdmin(), storeId, shopId, pedidos, fin);
  return { ...r, cursor, total, listados: pedidos.length };
}

export async function sincronizarPedidosTT(storeId: string, shopId: string, o: OpcoesSync) {
  return importarPagina(await acessoDaLoja(storeId, shopId), storeId, shopId, o);
}

export async function marcarSincronizada(storeId: string, shopId: string) {
  await supabaseAdmin().from("tiktok_connections").update({ last_synced_at: new Date().toISOString() }).eq("store_id", storeId).eq("shop_id", shopId);
}

// Recuperação: busca os pedidos que mudaram nos últimos dias e importa de novo. Pega o que um aviso perdido deixou para trás
// (pedido novo, mudança de status, cancelamento). Para sozinha quando acaba o tempo e continua no próximo dia.
export async function recuperarPedidosTT(storeId: string, shopId: string, o: { dias?: number; orcamentoMs: number }) {
  const inicio = Date.now();
  const acesso = await acessoDaLoja(storeId, shopId);
  const de = Math.floor(Date.now() / 1000) - (o.dias ?? 3) * 86400;
  const soma = { processed: 0, imported: 0, listings_created: 0, removed: 0, paginas: 0, completo: false };
  let cursor = "";
  for (let i = 0; i < 60 && Date.now() - inicio < o.orcamentoMs; i++) {
    const r = await importarPagina(acesso, storeId, shopId, { de, campo: "update_time", pageToken: cursor });
    soma.processed += r.processed;
    soma.imported += r.imported;
    soma.listings_created += r.listings_created;
    soma.removed += r.removed;
    soma.paginas++;
    cursor = r.cursor;
    if (!cursor) {
      soma.completo = true;
      await marcarSincronizada(storeId, shopId);
      break;
    }
  }
  return soma;
}
