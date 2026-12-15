import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { identificarCriadoresDoDia } from "@/lib/server/tiktok-criadores";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Descobre o criador (@) das vendas de afiliado de UM dia da TikTok Shop (a TikTok não informa o criador no pedido): usa a lista
// oficial de pedidos de afiliado da TikTok e, sem essa permissão, cruza os pedidos do dia com os relatórios de vídeos e LIVEs da loja.
// Se não tiver certeza, deixa o pedido sem @. Só lê da TikTok; grava o @ na venda (campo do afiliado).
// A tela chama dia a dia. Corpo: { shop_id, dia: "AAAA-MM-DD", pedido?: "id do pedido", refazer?: boolean }
// "refazer" confere de novo todos os pedidos de afiliado do dia e apaga o @ gravado que a TikTok não confirma.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["pedidos", "afiliados_tiktok", "integracoes"]);
    if (semAcesso) return semAcesso;
  }
  const body = await req.json().catch(() => ({}));
  const shopId = String(body.shop_id ?? "");
  const dia = String(body.dia ?? "");
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return NextResponse.json({ error: "Informe o dia (AAAA-MM-DD)" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte a loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });
  try {
    const r = await identificarCriadoresDoDia(user.id, shopId, ac, dia, {
      pedido: body.pedido ? String(body.pedido) : undefined,
      refazer: !!body.refazer,
      orcamentoMs: 50_000,
      detalhar: true,
    });
    return NextResponse.json(r);
  } catch (e) {
    console.error("TikTok criadores", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao identificar os criadores" }, { status: 502 });
  }
}
