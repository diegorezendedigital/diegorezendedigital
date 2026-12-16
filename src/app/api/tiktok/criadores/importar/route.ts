import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { importarCriadores, MAX_LINHAS_IMPORTACAO } from "@/lib/server/tiktok-criadores-importar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Grava o criador (@) de cada pedido a partir do arquivo "Pedidos de afiliados" do Seller Center da TikTok. A tela lê o arquivo e manda em
// lotes de até 1.500 pedidos. Corpo: { linhas: [{ pedido, criador, fonte: "live" | "video" | "vitrine" | "" }] }
// O @ fica gravado como confirmado e o cruzamento automático não mexe mais nele. Só mexe nas vendas da própria loja do usuário.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["pedidos", "afiliados_tiktok", "integracoes"]);
    if (semAcesso) return semAcesso;
  }
  const body = await req.json().catch(() => ({}));
  const linhas = (body as { linhas?: unknown }).linhas;
  if (!Array.isArray(linhas) || linhas.length === 0) return NextResponse.json({ error: "Nenhum pedido para importar" }, { status: 400 });
  if (linhas.length > MAX_LINHAS_IMPORTACAO) return NextResponse.json({ error: `Mande no máximo ${MAX_LINHAS_IMPORTACAO} pedidos por vez` }, { status: 400 });
  try {
    return NextResponse.json(await importarCriadores(user.id, linhas));
  } catch (e) {
    console.error("TikTok criadores importar", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao importar os criadores" }, { status: 502 });
  }
}
