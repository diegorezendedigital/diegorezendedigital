import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { notaFiscalML } from "@/lib/server/nota-fiscal-ml";
import type { RespostaNota } from "@/lib/nota-fiscal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Admin = ReturnType<typeof supabaseAdmin>;
type Venda = { marketplace_id: string | null; order_number: string | null; external_id: string | null; ml_user_id: string | null; listing_id: string | null };

const ERRO: RespostaNota = { ok: false, motivo: "erro", mensagem: "Não deu para buscar a nota fiscal agora. Tente de novo em instantes." };

// Lê a nota de um pedido (as vendas/itens dele, da loja). null: pedido não encontrado. ml: false quando não é do Mercado Livre.
async function lerNota(admin: Admin, storeId: string, ids: string[]): Promise<{ r: RespostaNota; ml: boolean } | null> {
  const { data, error } = await admin
    .from("sales")
    .select("id, marketplace_id, order_number, external_id, ml_user_id, listing_id")
    .eq("store_id", storeId)
    .in("id", ids);
  if (error) throw new Error(error.message);
  const vendas = (data ?? []) as Venda[];
  if (!vendas.length) return null;
  const mp = String(vendas[0].marketplace_id ?? "mercado_livre");
  if (mp !== "mercado_livre") return { r: { ok: false, motivo: "sem_nota", mensagem: "A leitura da nota fiscal ainda é só para o Mercado Livre." }, ml: false };
  let conta = vendas[0].ml_user_id ? String(vendas[0].ml_user_id) : "";
  if (!conta && vendas[0].listing_id) {
    const { data: an } = await admin.from("listings").select("ml_user_id").eq("id", vendas[0].listing_id).eq("store_id", storeId).maybeSingle();
    conta = an?.ml_user_id ? String(an.ml_user_id) : "";
  }
  if (!conta) return { r: { ok: false, motivo: "sem_conexao", mensagem: "Não achei a conta do Mercado Livre desta venda. Reprocesse os pedidos e tente de novo." }, ml: true };
  const pedido = String(vendas[0].order_number || String(vendas[0].external_id ?? "").split(":")[0] || "");
  if (!pedido) return { r: { ok: false, motivo: "sem_nota", mensagem: "Esta venda não tem o número do pedido." }, ml: true };
  return { r: await notaFiscalML(storeId, conta, pedido), ml: true };
}

// Guarda nas vendas se a nota foi lida, para a tabela de pedidos. Erros de leitura não são guardados (tenta de novo depois).
// Melhor esforço: sem as colunas nf_* no banco, a leitura funciona do mesmo jeito, só não fica guardada.
async function gravarNota(admin: Admin, storeId: string, ids: string[], r: RespostaNota): Promise<void> {
  const em = new Date().toISOString();
  const dados = r.ok
    ? { nf_status: "lida", nf_numero: r.nota.numero || null, nf_total: r.nota.total, nf_em: em }
    : r.motivo === "sem_nota"
      ? { nf_status: "sem_nota", nf_numero: null, nf_total: null, nf_em: em }
      : null;
  if (!dados) return;
  const { error } = await admin.from("sales").update(dados).eq("store_id", storeId).in("id", ids);
  if (error && !/nf_|column|schema cache/i.test(error.message)) console.error("nota fiscal: gravar", error.message);
}

const listaIds = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).map(String).filter(Boolean).slice(0, 50) : []);

// Nota fiscal dos pedidos (só leitura). Por enquanto, Mercado Livre.
// body: { sale_ids: string[] } — um pedido (painel do pedido); responde a nota.
// body: { pedidos: { chave: string; ids: string[] }[] } — até 25 pedidos da tabela, 4 por vez; responde { resultados: { chave, r }[] }.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["pedidos"]); if (semAcesso) return semAcesso; }
  const admin = supabaseAdmin();
  const body = await req.json().catch(() => ({}));

  if (Array.isArray(body.pedidos)) {
    const pedidos = (body.pedidos as unknown[])
      .slice(0, 25)
      .map((p) => {
        const o = (p ?? {}) as { chave?: unknown; ids?: unknown };
        return { chave: String(o.chave ?? ""), ids: listaIds(o.ids) };
      })
      .filter((p) => p.chave && p.ids.length);
    const inicio = Date.now();
    const resultados: { chave: string; r: RespostaNota }[] = [];
    let proximo = 0;
    const leitor = async () => {
      while (proximo < pedidos.length) {
        const p = pedidos[proximo++];
        // Perto do limite de tempo da função: o resto fica para a próxima vez
        if (Date.now() - inicio > 40000) {
          resultados.push({ chave: p.chave, r: ERRO });
          continue;
        }
        try {
          const x = await lerNota(admin, user.id, p.ids);
          if (!x) continue;
          if (x.ml) await gravarNota(admin, user.id, p.ids, x.r);
          resultados.push({ chave: p.chave, r: x.r });
        } catch (e) {
          console.error("nota fiscal (lote)", e instanceof Error ? e.message : e);
          resultados.push({ chave: p.chave, r: ERRO });
        }
      }
    };
    await Promise.all([leitor(), leitor(), leitor(), leitor()]);
    return NextResponse.json({ resultados });
  }

  try {
    const ids = listaIds(body.sale_ids);
    if (!ids.length) return NextResponse.json({ error: "Informe as vendas do pedido." }, { status: 400 });
    const x = await lerNota(admin, user.id, ids);
    if (!x) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    if (x.ml) await gravarNota(admin, user.id, ids, x.r);
    return NextResponse.json(x.r);
  } catch (e) {
    console.error("nota fiscal", e instanceof Error ? e.message : e);
    return NextResponse.json(ERRO);
  }
}
