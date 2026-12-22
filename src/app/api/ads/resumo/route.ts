import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { ehPeriodoAds, diaNoFuso } from "@/lib/ads-tiktok";
import { resumoMl } from "@/lib/server/ads-ml";
import { resumoShopee } from "@/lib/server/ads-shopee";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Só leitura: gasto de hoje, do mês e do período, com métricas, do Mercado Livre ou da Shopee.
// O TikTok tem a rota própria /api/tiktok/ads/resumo.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;
  const q = new URL(req.url).searchParams;
  const canal = q.get("canal") ?? "";
  const conta = q.get("conta") ?? "";
  const periodo = q.get("periodo") ?? "hoje";
  if (canal !== "ml" && canal !== "shopee") return NextResponse.json({ error: "Canal inválido" }, { status: 400 });
  if (!ehPeriodoAds(periodo)) return NextResponse.json({ error: "Período inválido" }, { status: 400 });
  const hoje = diaNoFuso("America/Sao_Paulo");
  try {
    if (canal === "ml") return NextResponse.json(await resumoMl(user.id, conta || null, periodo, hoje));
    if (!conta) return NextResponse.json({ error: "Informe a loja da Shopee" }, { status: 400 });
    return NextResponse.json(await resumoShopee(user.id, conta, periodo, hoje));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
