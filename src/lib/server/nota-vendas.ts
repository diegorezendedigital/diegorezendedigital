import { supabaseAdmin } from "@/lib/server/supabase-admin";
import type { RespostaNota } from "@/lib/nota-fiscal";

type Admin = ReturnType<typeof supabaseAdmin>;
type Guardar = { nf_status: "lida" | "sem_nota"; nf_numero: string | null; nf_total: number | null; nf_em: string };

// Sem as colunas no banco (migrações 20261226_nota_fiscal_vendas.sql e 20261226_cliente_nome.sql): a leitura funciona, só não fica guardada
const semColuna = (m: string) => /nf_|cliente_nome|column|schema cache/i.test(m);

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
  // O destinatário da nota é o nome do cliente que vale (separado: sem a coluna do cliente, a nota continua guardada)
  if (r.ok && r.nota.destinatario) {
    const { error: e2 } = await admin.from("sales").update({ cliente_nome: r.nota.destinatario.slice(0, 120) }).eq("store_id", storeId).in("id", ids);
    if (e2 && !semColuna(e2.message)) console.error("cliente: gravar", e2.message);
  }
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

// Nome do cliente de cada pedido, lido na sincronização (nome do comprador no marketplace).
// Só preenche venda que ainda não tem nome: o da nota fiscal, quando lida, vale mais e não é trocado.
export async function gravarClientes(admin: Admin, storeId: string, marketplace: string, porPedido: Map<string, string>): Promise<void> {
  const lista: [string, string][] = [];
  porPedido.forEach((nome, pedido) => {
    const n = nome.replace(/\s+/g, " ").trim().slice(0, 120);
    if (n && pedido) lista.push([pedido, n]);
  });
  for (let i = 0; i < lista.length; i += 10) {
    const respostas = await Promise.all(
      lista
        .slice(i, i + 10)
        .map(([pedido, nome]) =>
          admin.from("sales").update({ cliente_nome: nome }).eq("store_id", storeId).eq("marketplace_id", marketplace).eq("order_number", pedido).is("cliente_nome", null),
        ),
    );
    const erro = respostas.find((x) => x.error)?.error;
    if (erro) {
      if (!semColuna(erro.message)) console.error("cliente: gravar", marketplace, erro.message);
      return;
    }
  }
}

// Nome que o marketplace mostra mascarado (com *) não serve
export const nomeLegivel = (v: unknown): string => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t && !t.includes("*") ? t : "";
};
