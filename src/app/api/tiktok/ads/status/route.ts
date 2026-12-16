import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { credenciaisAds, redirectAds } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";

// Estado da conexão de ADS (sem tokens e sem chamar a TikTok): app configurado? tabela criada? quais contas estão conectadas?
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;
  const base = { configurado: !!credenciaisAds(), redirectUri: redirectAds() };
  const { data, error } = await supabaseAdmin()
    .from("tiktok_ads_conexoes")
    .select("advertiser_id, advertiser_name, moeda, fuso, connected_at, last_synced_at")
    .eq("store_id", user.id)
    .order("connected_at");
  if (error) return NextResponse.json({ ...base, contas: [], precisaSQL: /tiktok_ads_conexoes|schema cache|does not exist/i.test(error.message) });
  return NextResponse.json({ ...base, contas: data ?? [], precisaSQL: false });
}
