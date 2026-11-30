import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { MARKETPLACE_TT, produtosTT } from "@/lib/server/tiktok-promocoes";
import { IndiceSku } from "@/lib/sku";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Importa os anúncios (produtos ativos, uma linha por SKU) da loja da TikTok Shop para a tela de Anúncios. Só lê da TikTok.
// Body: { shop_id, cursor? } → uma página por chamada; a tela repete até has_more ficar falso.
// A chave do anúncio é o SKU da TikTok, a mesma usada na importação de pedidos (então não duplica).
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["anuncios", "integracoes", "promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  try {
    const b = await req.json().catch(() => ({}));
    const shopId = String(b.shop_id ?? "");
    if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
    const ac = await tokenTikTok(user.id, shopId);
    if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });

    const pag = await produtosTT(ac, String(b.cursor ?? ""), 40);
    const admin = supabaseAdmin();
    const { data: conn } = await admin.from("tiktok_connections").select("company_id").eq("store_id", user.id).eq("shop_id", shopId).maybeSingle();
    let empresa = (conn?.company_id as string | null) ?? null;
    if (!empresa) {
      const { data: padrao } = await admin.from("companies").select("id").eq("store_id", user.id).eq("is_default", true).maybeSingle();
      empresa = (padrao?.id as string | undefined) ?? null;
    }

    // Produtos do armazém pelo SKU, para já vir ligado
    const porSku = new IndiceSku<string>();
    for (let de = 0; ; de += 1000) {
      const { data: prods } = await admin.from("products").select("id, sku, cost_price").eq("store_id", user.id).not("sku", "is", null).order("id").range(de, de + 999);
      (prods ?? []).forEach((p) => porSku.add(String(p.sku ?? ""), p.id as string, Number(p.cost_price) > 0 ? 1 : 0));
      if (!prods || prods.length < 1000) break;
    }

    const ids = pag.skus.map((s) => s.sku_id);
    const existentes = new Map<string, { id: string; product_id: string | null }>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await admin.from("listings").select("id, external_id, product_id").eq("store_id", user.id).eq("marketplace_id", MARKETPLACE_TT).in("external_id", ids.slice(i, i + 100));
      (data ?? []).forEach((l) => existentes.set(l.external_id as string, { id: l.id as string, product_id: (l.product_id as string | null) ?? null }));
    }

    let criados = 0;
    let atualizados = 0;
    const novos: Record<string, unknown>[] = [];
    for (const s of pag.skus) {
      const titulo = [s.titulo, s.variacao].filter(Boolean).join(" - ") || s.sku_id;
      const ex = existentes.get(s.sku_id);
      if (ex) {
        const upd: Record<string, unknown> = { title: titulo, ml_user_id: shopId };
        if (s.preco > 0) upd.price = s.preco;
        if (s.seller_sku) upd.sku = s.seller_sku;
        if (!ex.product_id && s.seller_sku) {
          const pid = porSku.get(s.seller_sku);
          if (pid) upd.product_id = pid;
        }
        const { error } = await admin.from("listings").update(upd).eq("id", ex.id);
        if (!error) atualizados++;
      } else {
        novos.push({
          store_id: user.id,
          marketplace_id: MARKETPLACE_TT,
          external_id: s.sku_id,
          ml_user_id: shopId,
          title: titulo,
          price: s.preco > 0 ? s.preco : 0,
          ...(s.seller_sku ? { sku: s.seller_sku } : {}),
          product_id: s.seller_sku ? porSku.get(s.seller_sku) ?? null : null,
          company_id: empresa,
        });
      }
    }
    if (novos.length) {
      const { data, error } = await admin.from("listings").upsert(novos, { onConflict: "store_id,external_id", ignoreDuplicates: true }).select("id");
      if (error) throw new Error(error.message);
      criados = (data ?? []).length;
    }
    return NextResponse.json({ processed: pag.skus.length, created: criados, updated: atualizados, total: pag.total, cursor: pag.proximo, has_more: !!pag.proximo });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao importar os anúncios da TikTok Shop" }, { status: 500 });
  }
}
