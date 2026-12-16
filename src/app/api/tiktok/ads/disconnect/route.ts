import { NextResponse } from "next/server";
import { masterOuIntegracoes, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";

// Tira a conta de anúncios do app (o acesso guardado é apagado; na TikTok a autorização continua até o vendedor revogar lá)
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const bloqueio = masterOuIntegracoes(user);
  if (bloqueio) return bloqueio;
  const b = await req.json().catch(() => ({}));
  const { error } = await supabaseAdmin().from("tiktok_ads_conexoes").delete().eq("store_id", user.id).eq("advertiser_id", String(b.advertiser_id));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
