import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { marcarSincronizada, SemConexaoTT, sincronizarPedidosTT } from "@/lib/server/tiktok-pedidos";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Importa os pedidos da TikTok Shop como vendas (uma linha por produto do pedido), só lendo da TikTok: nada é alterado na loja.
// Mesmas regras do Mercado Livre e da Shopee: custo do produto do armazém ligado ao anúncio (na data da venda), imposto pelo CNPJ,
// taxas e frete do extrato financeiro da TikTok quando existe e, sem extrato, pela tabela de taxas da TikTok Shop.
// A tela chama em sequência (uma página de 50 pedidos por vez) até "has_more" ficar falso.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["pedidos", "anuncios", "inicio", "afiliados_tiktok", "integracoes"]);
    if (semAcesso) return semAcesso;
  }
  try {
    const body = await req.json().catch(() => ({}));
    const shopId = String(body.shop_id ?? "");
    if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });

    const dias = Math.min(Math.max(Number(body.days) || 30, 1), 90);
    const agora = Math.floor(Date.now() / 1000);
    // A primeira chamada fixa o começo do período; as seguintes devolvem o mesmo valor junto com o cursor
    const pedido = Math.floor(Number(body.de) || 0);
    const de = pedido > 0 ? Math.min(Math.max(pedido, agora - 365 * 86400), agora) : agora - dias * 86400;
    const cursor = body.cursor ? String(body.cursor) : "";

    const r = await sincronizarPedidosTT(user.id, shopId, { de, campo: "create_time", pageToken: cursor });
    if (!r.cursor) await marcarSincronizada(user.id, shopId);
    return NextResponse.json({
      processed: r.processed,
      imported: r.imported,
      listings_created: r.listings_created,
      removed: r.removed,
      listados: r.listados,
      de,
      cursor: r.cursor,
      total: r.total,
      has_more: !!r.cursor,
    });
  } catch (e) {
    if (e instanceof SemConexaoTT) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao sincronizar a TikTok Shop" }, { status: 500 });
  }
}
