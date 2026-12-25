import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { notaFiscalML } from "@/lib/server/nota-fiscal-ml";
import type { RespostaNota } from "@/lib/nota-fiscal";

export const dynamic = "force-dynamic";

// Nota fiscal de um pedido (só leitura), para o painel do pedido. Por enquanto, Mercado Livre.
// body: { sale_ids: string[] } — as vendas (itens) do pedido aberto, da mesma conta.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["pedidos"]); if (semAcesso) return semAcesso; }
  try {
    const body = await req.json().catch(() => ({}));
    const ids = Array.isArray(body.sale_ids) ? (body.sale_ids as unknown[]).map(String).filter(Boolean).slice(0, 50) : [];
    if (!ids.length) return NextResponse.json({ error: "Informe as vendas do pedido." }, { status: 400 });
    const admin = supabaseAdmin();
    const { data, error } = await admin
      .from("sales")
      .select("id, marketplace_id, order_number, external_id, ml_user_id, listing_id")
      .eq("store_id", user.id)
      .in("id", ids);
    if (error) throw new Error(error.message);
    const vendas = (data ?? []) as { marketplace_id: string | null; order_number: string | null; external_id: string | null; ml_user_id: string | null; listing_id: string | null }[];
    if (!vendas.length) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    const mp = String(vendas[0].marketplace_id ?? "mercado_livre");
    if (mp !== "mercado_livre")
      return NextResponse.json({ ok: false, motivo: "sem_nota", mensagem: "A leitura da nota fiscal ainda é só para o Mercado Livre." } as RespostaNota);
    let conta = vendas[0].ml_user_id ? String(vendas[0].ml_user_id) : "";
    if (!conta && vendas[0].listing_id) {
      const { data: an } = await admin.from("listings").select("ml_user_id").eq("id", vendas[0].listing_id).eq("store_id", user.id).maybeSingle();
      conta = an?.ml_user_id ? String(an.ml_user_id) : "";
    }
    if (!conta) return NextResponse.json({ ok: false, motivo: "sem_conexao", mensagem: "Não achei a conta do Mercado Livre desta venda. Reprocesse os pedidos e tente de novo." } as RespostaNota);
    const pedido = String(vendas[0].order_number || String(vendas[0].external_id ?? "").split(":")[0] || "");
    if (!pedido) return NextResponse.json({ ok: false, motivo: "sem_nota", mensagem: "Esta venda não tem o número do pedido." } as RespostaNota);
    return NextResponse.json(await notaFiscalML(user.id, conta, pedido));
  } catch (e) {
    console.error("nota fiscal", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, motivo: "erro", mensagem: "Não deu para buscar a nota fiscal agora. Tente de novo em instantes." } as RespostaNota);
  }
}
