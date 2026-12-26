import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { notaDaShopee, type RespostaNota } from "@/lib/nota-fiscal";

// Nota fiscal de um pedido da Shopee: o resumo que o vendedor enviou para a Shopee (número, série, chave, data e totais),
// lido do detalhe do pedido. A Shopee não devolve o XML, então frete, despesas e impostos da nota não vêm separados.
export async function notaFiscalShopee(storeId: string, shopId: string, orderSn: string): Promise<RespostaNota> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) return { ok: false, motivo: "sem_conexao", mensagem: "A loja da Shopee desta venda não está conectada. Reconecte em Integrações." };
  const det = await shopeeGet<{ response?: { order_list?: ({ order_sn: string; invoice_data?: unknown } & Record<string, unknown>)[] } }>(
    token,
    shopId,
    "/api/v2/order/get_order_detail",
    { order_sn_list: orderSn, response_optional_fields: "invoice_data" },
  );
  const o = (det.response?.order_list ?? []).find((p) => p.order_sn === orderSn);
  if (!o) return { ok: false, motivo: "erro", mensagem: "A Shopee não devolveu este pedido agora. Tente de novo em instantes." };
  const nota = notaDaShopee(o.invoice_data);
  if (nota === undefined) {
    // Só os nomes dos campos, sem dados do comprador
    console.error("nota fiscal Shopee sem o campo invoice_data", { campos: Object.keys(o).slice(0, 60) });
    return { ok: false, motivo: "erro", mensagem: "A Shopee não devolveu os dados da nota deste pedido." };
  }
  if (!nota) return { ok: false, motivo: "sem_nota", mensagem: "A Shopee ainda não tem a nota fiscal deste pedido. Ela aparece aqui depois que a nota for enviada para a Shopee." };
  return { ok: true, nota };
}
