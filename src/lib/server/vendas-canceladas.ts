import { supabaseAdmin } from "@/lib/server/supabase-admin";

type Admin = ReturnType<typeof supabaseAdmin>;
type Venda = Record<string, unknown> & { id: string };

// Pedido cancelado no marketplace depois de virar venda: a venda sai de "sales" (deixa de contar no faturamento,
// no custo e no lucro em todas as telas) e fica guardada em "vendas_canceladas" para a parte Cancelados dos pedidos.
// Sem a tabela (migração 20261223 não rodada) nada é apagado, a não ser com apagarSemTabela (a TikTok já apagava antes).
// quando: data do cancelamento por número do pedido, quando o marketplace informa. Devolve quantas vendas saíram.
export async function arquivarCanceladas(
  admin: Admin,
  storeId: string,
  alvo: { marketplace: string; pedidos?: string[]; ids?: string[] },
  motivo: string,
  opcoes: { apagarSemTabela?: boolean; quando?: Map<string, string> } = {}
): Promise<number> {
  const chaves = (alvo.ids && alvo.ids.length ? alvo.ids : alvo.pedidos ?? []).filter(Boolean);
  if (!chaves.length) return 0;
  let total = 0;
  for (let i = 0; i < chaves.length; i += 100) {
    const parte = chaves.slice(i, i + 100);
    let q = admin.from("sales").select("*").eq("store_id", storeId);
    q = alvo.ids && alvo.ids.length ? q.in("id", parte) : q.eq("marketplace_id", alvo.marketplace).in("order_number", parte);
    const { data, error } = await q;
    if (error) {
      console.error("vendas canceladas: leitura", error.message);
      continue;
    }
    const vendas = (data ?? []) as Venda[];
    if (!vendas.length) continue;
    const agora = new Date().toISOString();
    const linhas = vendas.map((s) => {
      const pedido = s.order_number ? String(s.order_number) : "";
      const quando = (pedido && opcoes.quando?.get(pedido)) || "";
      return {
        store_id: storeId,
        marketplace_id: (s.marketplace_id as string | null) ?? alvo.marketplace,
        ml_user_id: (s.ml_user_id as string | null) ?? null,
        order_number: pedido || null,
        pack_id: (s.pack_id as string | null) ?? null,
        external_id: String(s.external_id ?? s.id),
        sku: (s.sku as string | null) ?? null,
        title: (s.title as string | null) ?? null,
        quantity: Number(s.quantity) || 1,
        sale_price: Number(s.sale_price) || 0,
        cost_price: Number(s.cost_price) || 0,
        sold_at: (s.sold_at as string | null) ?? null,
        cancelled_at: quando && !isNaN(new Date(quando).getTime()) ? new Date(quando).toISOString() : agora,
        motivo,
        dados: s,
      };
    });
    const arquivo = await admin.from("vendas_canceladas").upsert(linhas, { onConflict: "store_id,external_id" });
    if (arquivo.error && !opcoes.apagarSemTabela) {
      console.error("vendas canceladas: arquivo", arquivo.error.message);
      continue;
    }
    const apagar = await admin.from("sales").delete().in("id", vendas.map((s) => s.id));
    if (apagar.error) {
      console.error("vendas canceladas: apagar", apagar.error.message);
      continue;
    }
    total += vendas.length;
  }
  return total;
}
