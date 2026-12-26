import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { notaFiscalML } from "@/lib/server/nota-fiscal-ml";
import { notaFiscalShopee } from "@/lib/server/nota-fiscal-shopee";
import { gravarNotaVendas } from "@/lib/server/nota-vendas";
import type { RespostaNota } from "@/lib/nota-fiscal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Admin = ReturnType<typeof supabaseAdmin>;
type Venda = { marketplace_id: string | null; order_number: string | null; external_id: string | null; ml_user_id: string | null; listing_id: string | null };

const ERRO: RespostaNota = { ok: false, motivo: "erro", mensagem: "Não deu para buscar a nota fiscal agora. Tente de novo em instantes." };

// Lê a nota de um pedido (as vendas/itens dele, da loja). null: pedido não encontrado.
// guardar: false quando o marketplace ainda não tem leitura da nota (nada é gravado na venda).
async function lerNota(admin: Admin, storeId: string, ids: string[]): Promise<{ r: RespostaNota; guardar: boolean } | null> {
  const { data, error } = await admin
    .from("sales")
    .select("id, marketplace_id, order_number, external_id, ml_user_id, listing_id")
    .eq("store_id", storeId)
    .in("id", ids);
  if (error) throw new Error(error.message);
  const vendas = (data ?? []) as Venda[];
  if (!vendas.length) return null;
  const mp = String(vendas[0].marketplace_id ?? "mercado_livre");
  if (mp !== "mercado_livre" && mp !== "shopee")
    return { r: { ok: false, motivo: "sem_nota", mensagem: "A leitura da nota fiscal ainda não existe para este marketplace." }, guardar: false };
  let conta = vendas[0].ml_user_id ? String(vendas[0].ml_user_id) : "";
  if (!conta && vendas[0].listing_id) {
    const { data: an } = await admin.from("listings").select("ml_user_id").eq("id", vendas[0].listing_id).eq("store_id", storeId).maybeSingle();
    conta = an?.ml_user_id ? String(an.ml_user_id) : "";
  }
  if (!conta) return { r: { ok: false, motivo: "sem_conexao", mensagem: "Não achei a conta do marketplace desta venda. Reprocesse os pedidos e tente de novo." }, guardar: true };
  const pedido = String(vendas[0].order_number || String(vendas[0].external_id ?? "").split(":")[0] || "");
  if (!pedido) return { r: { ok: false, motivo: "sem_nota", mensagem: "Esta venda não tem o número do pedido." }, guardar: true };
  return { r: mp === "shopee" ? await notaFiscalShopee(storeId, conta, pedido) : await notaFiscalML(storeId, conta, pedido), guardar: true };
}

const listaIds = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).map(String).filter(Boolean).slice(0, 50) : []);

// Nota fiscal dos pedidos (só leitura): Mercado Livre e Shopee.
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
          if (x.guardar) await gravarNotaVendas(admin, user.id, p.ids, x.r);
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
    if (x.guardar) await gravarNotaVendas(admin, user.id, ids, x.r);
    return NextResponse.json(x.r);
  } catch (e) {
    console.error("nota fiscal", e instanceof Error ? e.message : e);
    return NextResponse.json(ERRO);
  }
}
