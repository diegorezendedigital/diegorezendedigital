import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { extratoML, extratoShopee, extratoTikTok } from "@/lib/server/extrato-venda";
import type { RespostaExtrato } from "@/lib/extrato";

export const dynamic = "force-dynamic";

type VendaExtrato = {
  id: string;
  marketplace_id: string | null;
  order_number: string | null;
  external_id: string | null;
  ml_user_id: string | null;
  listing_id: string | null;
  sold_at: string | null;
  fees_total: number | null;
  sale_price: number | null;
  quantity: number | null;
};

// Extrato real de um pedido no marketplace (só leitura), para o painel do pedido.
// body: { sale_ids: string[] } — as vendas (itens) do pedido aberto; todas precisam ser da mesma conta e do mesmo marketplace.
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
      .select("id, marketplace_id, order_number, external_id, ml_user_id, listing_id, sold_at, fees_total, sale_price, quantity")
      .eq("store_id", user.id)
      .in("id", ids);
    if (error) throw new Error(error.message);
    const vendas = (data ?? []) as VendaExtrato[];
    if (!vendas.length) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });

    const mp = String(vendas[0].marketplace_id ?? "");
    let conta = vendas[0].ml_user_id ? String(vendas[0].ml_user_id) : "";
    if (vendas.some((v) => String(v.marketplace_id ?? "") !== mp || (v.ml_user_id && conta && String(v.ml_user_id) !== conta)))
      return NextResponse.json({ error: "As vendas informadas não são do mesmo pedido." }, { status: 400 });
    // Venda antiga sem a conta gravada: usa a conta do anúncio
    if (!conta && vendas[0].listing_id) {
      const { data: an } = await admin.from("listings").select("ml_user_id").eq("id", vendas[0].listing_id).eq("store_id", user.id).maybeSingle();
      conta = an?.ml_user_id ? String(an.ml_user_id) : "";
    }
    const semConta: RespostaExtrato = { ok: false, motivo: "sem_conexao", mensagem: "Não achei a conta do marketplace desta venda. Reprocesse os pedidos e tente de novo." };
    if (!conta) return NextResponse.json(semConta);

    const pedidos: string[] = Array.from(new Set(vendas.map((v) => String(v.order_number || String(v.external_id ?? "").split(":")[0] || "")))).filter((x) => x.length > 0);
    if (!pedidos.length) return NextResponse.json({ ok: false, motivo: "sem_extrato", mensagem: "Esta venda não tem o número do pedido do marketplace." } as RespostaExtrato);

    let r: RespostaExtrato;
    if (mp === "mercado_livre") r = await extratoML(user.id, conta, pedidos);
    else if (mp === "shopee")
      r = await extratoShopee(
        user.id,
        conta,
        pedidos[0],
        vendas.reduce((t, v) => t + (Number(v.sale_price) || 0), 0),
        vendas.reduce((t, v) => t + Math.max(Number(v.quantity) || 1, 1), 0),
        vendas.map((v) => {
          const qtd = Math.max(Number(v.quantity) || 1, 1);
          return { preco: (Number(v.sale_price) || 0) / qtd, qtd };
        }),
      );
    else if (mp === "tiktok_shop") r = await extratoTikTok(user.id, conta, pedidos[0], vendas[0].sold_at ? String(vendas[0].sold_at) : null);
    else r = { ok: false, motivo: "sem_extrato", mensagem: "Este marketplace ainda não tem extrato por pedido aqui." };

    if (r.ok) r = { ...r, gravado: Math.round(vendas.reduce((t, v) => t + (Number(v.fees_total) || 0), 0) * 100) / 100 };
    return NextResponse.json(r);
  } catch (e) {
    console.error("extrato da venda", e);
    return NextResponse.json({ ok: false, motivo: "erro", mensagem: "Não deu para buscar o extrato agora. Tente de novo em instantes." } as RespostaExtrato);
  }
}
