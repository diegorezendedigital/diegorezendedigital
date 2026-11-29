import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { atividadesTT, type AtividadeTT } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ENCERRADA = /^(EXPIRED|DEACTIVATED|ENDED|CANCELL?ED|CLOSED)/i;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Promoções da loja na TikTok Shop (desconto de produto, preço fixo e oferta relâmpago). Só leitura.
// periodo=ativas traz as que estão acontecendo e as programadas; periodo=encerradas traz as que já acabaram.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const url = new URL(req.url);
  const shopId = url.searchParams.get("shop_id") ?? "";
  const encerradas = url.searchParams.get("periodo") === "encerradas";
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });

  const erros: Record<string, string> = {};
  const todas: AtividadeTT[] = [];
  let amostra: Record<string, unknown> | null = null;
  try {
    const r = await atividadesTT(ac);
    todas.push(...r.lista);
    amostra = r.amostra;
  } catch (e) {
    // Se a busca geral não for aceita, tenta um status por vez
    erros.todas = msg(e);
    for (const st of ["ONGOING", "NOT_START", "DRAFT", "EXPIRED", "DEACTIVATED"]) {
      try {
        const r = await atividadesTT(ac, st);
        todas.push(...r.lista);
        amostra = amostra ?? r.amostra;
      } catch (e2) {
        erros[st] = msg(e2);
      }
    }
  }

  const agora = Math.floor(Date.now() / 1000);
  const acabou = (a: AtividadeTT) => ENCERRADA.test(a.status) || (a.fim > 0 && a.fim < agora && !/^ONGOING/i.test(a.status));
  const unicas = Array.from(new Map(todas.map((a) => [a.id, a])).values());
  const ativas = unicas.filter((a) => !acabou(a)).sort((a, b) => a.inicio - b.inicio);
  const fim = unicas.filter(acabou).sort((a, b) => b.fim - a.fim);
  return NextResponse.json({
    atividades: encerradas ? fim : ativas,
    contagem: { ativas: ativas.length, encerradas: fim.length },
    erros,
    amostra,
  });
}
