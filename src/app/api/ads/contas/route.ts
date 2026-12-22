import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { listConnections } from "@/lib/server/ml";

export const dynamic = "force-dynamic";

// Contas do Mercado Livre e lojas da Shopee conectadas (sem tokens) para a tela de ADS.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;
  try {
    const [ml, sp] = await Promise.all([
      listConnections(user.id).catch(() => []),
      supabaseAdmin().from("shopee_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id).order("connected_at"),
    ]);
    return NextResponse.json({
      ml: ml.map((c) => ({ id: c.ml_user_id, nome: c.store_name || c.nickname || c.ml_user_id })),
      shopee: ((sp.data ?? []) as { shop_id: string; shop_name: string | null; store_name: string | null }[]).map((c) => ({ id: String(c.shop_id), nome: c.store_name || c.shop_name || String(c.shop_id) })),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
