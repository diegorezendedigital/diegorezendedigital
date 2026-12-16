import { NextResponse } from "next/server";
import { verifyState } from "@/lib/server/ml";
import { anunciantesDoToken, guardarContasAds, trocarCodigoAds } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";

// A TikTok volta aqui com ?auth_code=...&state=... depois que o vendedor autoriza o app de ADS.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const voltar = (qs: string) => NextResponse.redirect(new URL(`/dashboard/ads-tiktok?${qs}`, url));
  try {
    const storeId = verifyState(url.searchParams.get("state"));
    const codigo = url.searchParams.get("auth_code") || url.searchParams.get("code");
    if (!codigo) return voltar("erro=negado");
    if (!storeId) return voltar("erro=conexao&detalhe=" + encodeURIComponent("O link de autorização expirou. Toque em Conectar de novo."));
    const t = await trocarCodigoAds(codigo);
    const contas = await anunciantesDoToken(t.access_token, t.advertiser_ids);
    await guardarContasAds(storeId, t, contas);
    return voltar(`conectado=${contas.length}`);
  } catch (e) {
    console.error(e);
    return voltar(`erro=conexao&detalhe=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 200) : "")}`);
  }
}
