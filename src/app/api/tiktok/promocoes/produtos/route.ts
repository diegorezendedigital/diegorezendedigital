import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { analisarSku, carregarContexto, produtosTT } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Produtos (SKUs) ativos da loja na TikTok Shop com o custo do armazém, a margem de hoje e o desconto máximo que mantém a margem mínima.
// Uma página por chamada: a tela pede a seguinte com o "cursor". Só leitura.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const url = new URL(req.url);
  const shopId = url.searchParams.get("shop_id") ?? "";
  const cursor = url.searchParams.get("cursor") ?? "";
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });
  try {
    const p = await produtosTT(ac, cursor);
    const ctx = await carregarContexto(user.id, shopId, p.skus);
    return NextResponse.json({ skus: p.skus.map((s) => analisarSku(s, ctx)), cursor: p.proximo, total: p.total, amostra: p.amostra });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
