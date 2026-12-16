import { NextResponse } from "next/server";
import { masterOuIntegracoes, userFromRequest } from "@/lib/server/supabase-admin";
import { signState } from "@/lib/server/ml";
import { urlAutorizacaoAds } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";

// Devolve o link para o vendedor autorizar o app de ADS da TikTok (conta de anúncios / GMV Max).
export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req);
    if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    const bloqueio = masterOuIntegracoes(user);
    if (bloqueio) return bloqueio;
    return NextResponse.json({ url: urlAutorizacaoAds(signState(user.id)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro" }, { status: 400 });
  }
}
