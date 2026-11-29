import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { executarRegraTT, type RegraTT } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Rodada diária do robô de promoções da TikTok Shop (vercel.json): roda as regras ligadas, as mais antigas primeiro.
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const inicio = Date.now();
  const { data, error } = await supabaseAdmin().from("tiktok_promo_rules").select("*").eq("ativo", true).order("ultima_execucao", { ascending: true, nullsFirst: true }).limit(20);
  // Tabela do robô ainda não criada no Supabase: nada a fazer (não é falha da rodada)
  if (error && /tiktok_promo_rules|schema cache|does not exist/i.test(error.message)) return NextResponse.json({ regras: 0, criadas: 0, erros: 0, aviso: "Tabela do robô de promoções ainda não criada." });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const resumo = { regras: 0, criadas: 0, erros: 0 };
  for (const r of (data ?? []) as RegraTT[]) {
    const restante = 52_000 - (Date.now() - inicio);
    if (restante < 15_000) break;
    const res = await executarRegraTT(r, { limiteMs: restante - 4_000 });
    resumo.regras++;
    if (res.criada && res.criada.itens > 0) resumo.criadas++;
    resumo.erros += res.erros.length;
  }
  return NextResponse.json(resumo);
}
