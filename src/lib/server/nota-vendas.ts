import { supabaseAdmin } from "@/lib/server/supabase-admin";
import type { RespostaNota } from "@/lib/nota-fiscal";

type Admin = ReturnType<typeof supabaseAdmin>;
type Guardar = { nf_status: "lida" | "sem_nota"; nf_numero: string | null; nf_total: number | null; nf_em: string };

// Sem as colunas nf_* no banco (migração 20261226_nota_fiscal_vendas.sql não rodada): a leitura funciona, só não fica guardada
const semColuna = (m: string) => /nf_|column|schema cache/i.test(m);

// O que fica guardado na venda: lida (com número e total) ou sem_nota. Erro de leitura não é guardado (tenta de novo depois).
function paraGuardar(r: RespostaNota, em: string): Guardar | null {
  if (r.ok) return { nf_status: "lida", nf_numero: r.nota.numero || null, nf_total: r.nota.total, nf_em: em };
  if (r.motivo === "sem_nota") return { nf_status: "sem_nota", nf_numero: null, nf_total: null, nf_em: em };
  return null;
}

// Por vendas (ids do pedido): painel do pedido e tabela de pedidos
export async function gravarNotaVendas(admin: Admin, storeId: string, ids: string[], r: RespostaNota): Promise<void> {
  const dados = paraGuardar(r, new Date().toISOString());
  if (!dados || !ids.length) return;
  const { error } = await admin.from("sales").update(dados).eq("store_id", storeId).in("id", ids);
  if (error && !semColuna(error.message)) console.error("nota fiscal: gravar", error.message);
}

// Por pedido (order_number), na sincronização de um marketplace. "Sem nota" não apaga uma nota já lida.
export async function gravarNotasPorPedido(admin: Admin, storeId: string, marketplace: string, porPedido: Map<string, RespostaNota>): Promise<void> {
  const em = new Date().toISOString();
  const sem: string[] = [];
  const lidas: { pedido: string; dados: Guardar }[] = [];
  porPedido.forEach((r, pedido) => {
    const d = paraGuardar(r, em);
    if (!d) return;
    if (d.nf_status === "sem_nota") sem.push(pedido);
    else lidas.push({ pedido, dados: d });
  });
  for (let i = 0; i < sem.length; i += 200) {
    const { error } = await admin
      .from("sales")
      .update({ nf_status: "sem_nota", nf_numero: null, nf_total: null, nf_em: em })
      .eq("store_id", storeId)
      .eq("marketplace_id", marketplace)
      .in("order_number", sem.slice(i, i + 200))
      .or("nf_status.is.null,nf_status.eq.sem_nota");
    if (error) {
      if (!semColuna(error.message)) console.error("nota fiscal: gravar", marketplace, error.message);
      return;
    }
  }
  for (let i = 0; i < lidas.length; i += 10) {
    const respostas = await Promise.all(
      lidas.slice(i, i + 10).map((x) => admin.from("sales").update(x.dados).eq("store_id", storeId).eq("marketplace_id", marketplace).eq("order_number", x.pedido)),
    );
    const erro = respostas.find((x) => x.error)?.error;
    if (erro) {
      if (!semColuna(erro.message)) console.error("nota fiscal: gravar", marketplace, erro.message);
      return;
    }
  }
}
