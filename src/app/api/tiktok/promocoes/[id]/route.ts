import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { detalheAtividadeTT, enriquecerItensTT } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Produtos de uma promoção da TikTok Shop, com o preço ou o desconto de cada um. Só leitura.
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const q = new URL(req.url).searchParams;
  const shopId = q.get("shop_id") ?? "";
  const pct = (k: string) => Math.min(60, Math.max(0, Number(q.get(k)) || 0));
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });
  try {
    const d = await detalheAtividadeTT(ac, params.id);
    let itens = d.itens as unknown[];
    let erroItens = "";
    try {
      itens = await enriquecerItensTT(ac, user.id, shopId, d.itens, pct("afiliado"), pct("ads"));
    } catch (e) {
      erroItens = e instanceof Error ? e.message : String(e);
    }
    return NextResponse.json({ ...d, itens, ...(erroItens ? { erro_itens: erroItens } : {}) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
