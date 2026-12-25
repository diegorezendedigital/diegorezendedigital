import { supabaseAdmin } from "@/lib/server/supabase-admin";
import type { Envio } from "@/lib/envio";

type Admin = ReturnType<typeof supabaseAdmin>;

// Grava a situação de envio nas vendas de cada pedido (pela coluna order_number). Melhor esforço: sem as colunas
// de envio no banco ou com erro, a sincronização continua normalmente.
export async function gravarEnvio(admin: Admin, storeId: string, marketplace: string, porPedido: Map<string, Envio>): Promise<void> {
  if (porPedido.size === 0) return;
  const grupos = new Map<string, { envio: Envio; pedidos: string[] }>();
  porPedido.forEach((envio, pedido) => {
    const k = `${envio.situacao}|${envio.detalhe}`;
    const g = grupos.get(k) ?? { envio, pedidos: [] };
    g.pedidos.push(pedido);
    grupos.set(k, g);
  });
  const agora = new Date().toISOString();
  for (const g of Array.from(grupos.values())) {
    for (let i = 0; i < g.pedidos.length; i += 200) {
      let q = admin
        .from("sales")
        .update({ envio_status: g.envio.situacao, envio_detalhe: g.envio.detalhe, envio_em: agora })
        .eq("store_id", storeId)
        .in("order_number", g.pedidos.slice(i, i + 200));
      q = marketplace === "mercado_livre" ? q.or("marketplace_id.eq.mercado_livre,marketplace_id.is.null") : q.eq("marketplace_id", marketplace);
      const r = await q;
      if (r.error) {
        if (!/envio_|column|schema cache/i.test(r.error.message)) console.error("situação de envio", marketplace, r.error.message);
        return;
      }
    }
  }
}
