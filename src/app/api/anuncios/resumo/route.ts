import { NextResponse } from "next/server";
import { supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken, listConnections, mlGet } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Conta = { id: string; nome: string; ativos: number | null; erro?: string };
type Resposta = { mercado_livre: Conta[]; shopee: Conta[]; tiktok: Conta[] };

// Quantos anúncios ativos cada conta tem, por marketplace. Só conta; não altera nada.
// Mercado Livre: anúncios com status active (uma publicação conta uma vez, mesmo com variações).
// Shopee: produtos com status NORMAL (publicados). TikTok Shop: produtos com status ACTIVATE.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const [ml, sp, tt] = await Promise.all([
    listConnections(user.id).catch(() => []),
    supabaseAdmin().from("shopee_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id),
    supabaseAdmin().from("tiktok_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id),
  ]);

  const mercado_livre: Conta[] = await Promise.all(
    ml.map(async (c) => {
      const base = { id: c.ml_user_id, nome: c.nickname || c.ml_user_id };
      try {
        const token = await getAccessToken(user.id, c.ml_user_id);
        if (!token) return { ...base, ativos: null, erro: "Sem acesso: reconecte em Integrações" };
        const r = await mlGet<{ paging?: { total?: number } }>(token, `/users/${c.ml_user_id}/items/search?status=active&limit=1`);
        return { ...base, ativos: Number(r.paging?.total ?? 0) };
      } catch (e) {
        return { ...base, ativos: null, erro: e instanceof Error ? e.message : "Erro no Mercado Livre" };
      }
    })
  );

  const shopee: Conta[] = await Promise.all(
    ((sp.data ?? []) as { shop_id: string | number; shop_name: string | null; store_name: string | null }[]).map(async (c) => {
      const shopId = String(c.shop_id);
      const base = { id: shopId, nome: c.store_name || c.shop_name || shopId };
      try {
        const token = await tokenShopee(user.id, shopId);
        if (!token) return { ...base, ativos: null, erro: "Sem acesso: reconecte em Integrações" };
        const r = await shopeeGet<{ response?: { total_count?: number } }>(token, shopId, "/api/v2/product/get_item_list", { offset: 0, page_size: 1, item_status: "NORMAL" });
        return { ...base, ativos: Number(r.response?.total_count ?? 0) };
      } catch (e) {
        return { ...base, ativos: null, erro: e instanceof Error ? e.message : "Erro na Shopee" };
      }
    })
  );

  const tiktok: Conta[] = await Promise.all(
    ((tt.data ?? []) as { shop_id: string; shop_name: string | null; store_name: string | null }[]).map(async (c) => {
      const base = { id: c.shop_id, nome: c.store_name || c.shop_name || c.shop_id };
      try {
        const ac = await tokenTikTok(user.id, c.shop_id);
        if (!ac) return { ...base, ativos: null, erro: "Sem acesso: reconecte em Integrações" };
        const d = await ttsRequest<{ total_count?: number; products?: unknown[] }>("POST", "/product/202309/products/search", ac.token, {
          query: { page_size: 1 },
          body: { status: "ACTIVATE" },
          shopCipher: ac.cipher,
        });
        return { ...base, ativos: Number(d.total_count ?? d.products?.length ?? 0) };
      } catch (e) {
        return { ...base, ativos: null, erro: e instanceof Error ? e.message : "Erro no TikTok Shop" };
      }
    })
  );

  const resposta: Resposta = { mercado_livre, shopee, tiktok };
  return NextResponse.json(resposta);
}
