import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import { diaDoEpoch, identificarPendentesTT } from "@/lib/server/tiktok-criadores";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Rotina diária (vercel.json): para cada loja da TikTok Shop, descobre o criador (@) das vendas de afiliado dos últimos 3 dias que ainda
// não têm criador (ou só têm um "provável"). Roda depois da recuperação de pedidos, quando os relatórios de vídeos e LIVEs do dia
// anterior já saíram. A Vercel envia "Authorization: Bearer <CRON_SECRET>"; sem o segredo configurado, a rota se recusa a rodar.
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const inicio = Date.now();
  const { data, error } = await supabaseAdmin().from("tiktok_connections").select("store_id, shop_id").limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const agora = Math.floor(Date.now() / 1000);
  const dias = [1, 2, 3].map((d) => diaDoEpoch(agora - d * 86400));
  const resumo = { lojas: 0, dias: 0, certos: 0, provaveis: 0, semDado: 0, incompletas: 0, erros: 0 };
  for (const c of (data ?? []) as { store_id: string; shop_id: string }[]) {
    const restante = 54_000 - (Date.now() - inicio);
    if (restante < 8_000) {
      resumo.incompletas++;
      continue;
    }
    try {
      const ac = await tokenTikTok(c.store_id, c.shop_id);
      if (!ac) continue; // loja desautorizada: o vendedor precisa conectar de novo
      const r = await identificarPendentesTT(c.store_id, c.shop_id, ac, { dias, orcamentoMs: restante - 4_000 });
      resumo.lojas++;
      resumo.dias += r.dias;
      resumo.certos += r.certos;
      resumo.provaveis += r.provaveis;
      resumo.semDado += r.semDado;
    } catch (e) {
      console.error("TikTok criadores", c.shop_id, e);
      resumo.erros++;
    }
  }
  return NextResponse.json(resumo);
}
