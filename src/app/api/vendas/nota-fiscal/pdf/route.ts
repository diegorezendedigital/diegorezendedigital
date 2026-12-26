import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { pdfNotaML } from "@/lib/server/nota-fiscal-ml";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PDF (DANFE) da nota fiscal de um pedido, o que o marketplace guarda. Por enquanto, Mercado Livre
// (a Shopee não entrega o arquivo da nota pela integração).
// body: { sale_ids: string[] } — as vendas/itens do pedido. Responde o arquivo PDF.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["pedidos"]); if (semAcesso) return semAcesso; }
  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.sale_ids) ? (body.sale_ids as unknown[]).map(String).filter(Boolean).slice(0, 50) : [];
  if (!ids.length) return NextResponse.json({ error: "Informe as vendas do pedido." }, { status: 400 });
  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("sales")
    .select("marketplace_id, order_number, external_id, ml_user_id, listing_id")
    .eq("store_id", user.id)
    .in("id", ids);
  if (error) {
    console.error("nota fiscal PDF: vendas", error.message);
    return NextResponse.json({ error: "Não deu para buscar a nota agora. Tente de novo em instantes." }, { status: 500 });
  }
  const vendas = data ?? [];
  if (!vendas.length) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const mp = String(vendas[0].marketplace_id ?? "mercado_livre");
  if (mp !== "mercado_livre")
    return NextResponse.json(
      {
        error:
          mp === "shopee"
            ? "A Shopee não entrega o PDF da nota pela integração. Baixe pelo seu emissor de notas ou pela Central do Vendedor da Shopee."
            : "O PDF da nota ainda não existe para este marketplace.",
      },
      { status: 400 },
    );
  let conta = vendas[0].ml_user_id ? String(vendas[0].ml_user_id) : "";
  if (!conta && vendas[0].listing_id) {
    const { data: an } = await admin.from("listings").select("ml_user_id").eq("id", vendas[0].listing_id).eq("store_id", user.id).maybeSingle();
    conta = an?.ml_user_id ? String(an.ml_user_id) : "";
  }
  if (!conta) return NextResponse.json({ error: "Não achei a conta do Mercado Livre desta venda. Reprocesse os pedidos e tente de novo." }, { status: 400 });
  const pedido = String(vendas[0].order_number || String(vendas[0].external_id ?? "").split(":")[0] || "");
  if (!pedido) return NextResponse.json({ error: "Esta venda não tem o número do pedido." }, { status: 400 });
  try {
    const r = await pdfNotaML(user.id, conta, pedido);
    if (!r.ok) return NextResponse.json({ error: r.mensagem }, { status: 404 });
    return new NextResponse(r.pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="nota-fiscal-${pedido.replace(/[^\w-]/g, "")}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("nota fiscal PDF", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Não deu para baixar o PDF agora. Tente de novo em instantes." }, { status: 502 });
  }
}
