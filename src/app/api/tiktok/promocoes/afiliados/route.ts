import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { sondaAfiliados } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Colaborações com criadores da loja (onde nasce a oferta relâmpago do afiliado). Só leitura: mostra o que a TikTok responder ou o motivo da recusa.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const shopId = new URL(req.url).searchParams.get("shop_id") ?? "";
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });
  try {
    return NextResponse.json(await sondaAfiliados(ac));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
