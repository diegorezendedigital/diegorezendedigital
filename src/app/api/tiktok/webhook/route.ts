import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { webhookValido } from "@/lib/server/tiktok";
import { SemConexaoTT, sincronizarPedidosTT } from "@/lib/server/tiktok-pedidos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Avisos (webhooks) da TikTok Shop. Cada aviso de pedido (pedido novo, mudança de status, cancelamento, devolução...) traz o
// número do pedido: o sistema confere a assinatura, busca esse pedido na TikTok e atualiza as vendas dele (importa, corrige
// status e valores, remove se foi cancelado). A importação é idempotente: o mesmo aviso recebido de novo (a TikTok repete quando
// não recebe resposta) não duplica nada. O que um aviso perdido deixar para trás é recuperado pela rotina diária (/api/cron/tiktok-recuperar).
//
// Configurar no Partner Center (aplicativo > Webhook): https://www.diegorezendedigital.com.br/api/tiktok/webhook

type Aviso = {
  type?: number | string;
  tts_notification_id?: string;
  shop_id?: string | number;
  timestamp?: number;
  data?: { order_id?: string | number; order_status?: string };
};

export async function POST(req: Request) {
  // A assinatura é calculada sobre o corpo exatamente como chegou: lê como texto antes de qualquer conversão
  const corpo = await req.text();
  let valido = false;
  try {
    valido = webhookValido(corpo, req.headers.get("authorization"));
  } catch (e) {
    console.error("TikTok webhook: chaves do app não configuradas", e);
    return NextResponse.json({ error: "Webhook não configurado" }, { status: 503 });
  }
  if (!valido) return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });

  let aviso: Aviso;
  try {
    aviso = JSON.parse(corpo) as Aviso;
  } catch {
    return NextResponse.json({ error: "Corpo inválido" }, { status: 400 });
  }

  const pedido = aviso.data?.order_id != null ? String(aviso.data.order_id) : "";
  const loja = aviso.shop_id != null ? String(aviso.shop_id) : "";
  // Avisos que não são de pedido (produto, autorização...) ou de loja que não temos: nada a fazer, responde ok para a TikTok não repetir
  if (!pedido || !loja) return NextResponse.json({ ok: true, ignorado: true });

  try {
    const { data, error } = await supabaseAdmin().from("tiktok_connections").select("store_id").eq("shop_id", loja);
    if (error) throw new Error(error.message);
    const lojas = Array.from(new Set(((data ?? []) as { store_id: string }[]).map((x) => x.store_id)));
    if (!lojas.length) return NextResponse.json({ ok: true, ignorado: true });
    for (const storeId of lojas) {
      try {
        await sincronizarPedidosTT(storeId, loja, { ids: [pedido] });
      } catch (e) {
        if (e instanceof SemConexaoTT) continue; // loja desconectada ou desautorizada: não há o que atualizar, e repetir o aviso não ajuda
        throw e;
      }
    }
    return NextResponse.json({ ok: true, pedido });
  } catch (e) {
    // Resposta de erro faz a TikTok tentar de novo mais tarde; a rotina diária também recupera
    console.error("TikTok webhook: falha ao atualizar o pedido", pedido, e);
    return NextResponse.json({ error: "Falha ao atualizar o pedido" }, { status: 500 });
  }
}

// Verificação de endereço (a TikTok e o Partner Center podem testar se a URL responde)
export async function GET() {
  return NextResponse.json({ ok: true, servico: "Diego Rezende Digital - avisos da TikTok Shop" });
}
