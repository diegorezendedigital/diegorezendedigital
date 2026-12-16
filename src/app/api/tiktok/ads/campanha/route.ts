import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { mudarStatusCampanha } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";

// Pausa ou ativa UMA campanha (só estes dois estados; nunca exclui). { advertiser_id, campaign_id, acao: "pausar" | "ativar" }
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;
  const b = await req.json().catch(() => ({}));
  const conta = String(b.advertiser_id ?? "");
  const campanha = String(b.campaign_id ?? "");
  const acao = b.acao;
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(conta) || !/^[A-Za-z0-9_-]{3,40}$/.test(campanha) || (acao !== "pausar" && acao !== "ativar")) {
    return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  }
  try {
    await mudarStatusCampanha(user.id, conta, campanha, acao);
    console.log(`[ads] ${acao} campanha ${campanha} (conta ${conta}) por ${user.id}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
