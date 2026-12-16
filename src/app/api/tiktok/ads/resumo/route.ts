import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { ehPeriodoAds } from "@/lib/ads-tiktok";
import { montarResumo } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Só leitura: saldo da conta, gasto de hoje e números de cada campanha no período. Nada é criado nem alterado.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;
  const q = new URL(req.url).searchParams;
  const conta = q.get("advertiser_id") ?? "";
  const periodo = q.get("periodo") ?? "hoje";
  if (!conta) return NextResponse.json({ error: "Informe a conta de anúncios" }, { status: 400 });
  if (!ehPeriodoAds(periodo)) return NextResponse.json({ error: "Período inválido" }, { status: 400 });
  try {
    return NextResponse.json(await montarResumo(user.id, conta, periodo));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
