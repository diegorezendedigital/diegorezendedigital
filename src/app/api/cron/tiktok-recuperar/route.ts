import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { recuperarPedidosTT, SemConexaoTT } from "@/lib/server/tiktok-pedidos";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recuperação diária dos pedidos da TikTok Shop (vercel.json). Para cada loja conectada, busca os pedidos que mudaram nos últimos
// dias e atualiza as vendas: recupera pedido novo, mudança de status ou cancelamento cujo aviso (webhook) não chegou.
// A Vercel envia "Authorization: Bearer <CRON_SECRET>"; sem o segredo configurado, a rota se recusa a rodar.
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const inicio = Date.now();
  const { data, error } = await supabaseAdmin().from("tiktok_connections").select("store_id, shop_id").order("last_synced_at", { ascending: true, nullsFirst: true }).limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const resumo = { lojas: 0, pedidos: 0, importados: 0, removidos: 0, incompletas: 0, desconectadas: 0, erros: 0 };
  for (const c of (data ?? []) as { store_id: string; shop_id: string }[]) {
    const restante = 52_000 - (Date.now() - inicio);
    if (restante < 8_000) {
      resumo.incompletas++;
      continue;
    }
    try {
      const r = await recuperarPedidosTT(c.store_id, c.shop_id, { dias: 3, orcamentoMs: restante - 6_000 });
      resumo.lojas++;
      resumo.pedidos += r.processed;
      resumo.importados += r.imported;
      resumo.removidos += r.removed;
      if (!r.completo) resumo.incompletas++;
    } catch (e) {
      if (e instanceof SemConexaoTT) resumo.desconectadas++; // autorização revogada ou expirada: o vendedor precisa conectar de novo
      else {
        console.error("TikTok recuperar", c.shop_id, e);
        resumo.erros++;
      }
    }
  }
  return NextResponse.json(resumo);
}
