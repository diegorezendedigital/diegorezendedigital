// Situação de envio do pedido, igual para os três marketplaces. A sincronização de cada um lê o status do
// pedido (ou do envio, no Mercado Livre) e grava em sales.envio_status (situação) e sales.envio_detalhe (o passo).
export type SituacaoEnvio = "aguardando" | "despachado" | "entregue" | "nao_entregue" | "devolucao" | "cancelado";
export type Envio = { situacao: SituacaoEnvio; detalhe: string };

export const NOME_ENVIO: Record<SituacaoEnvio, string> = {
  aguardando: "Aguardando envio",
  despachado: "Despachado",
  entregue: "Entregue",
  nao_entregue: "Não entregue",
  devolucao: "Em devolução",
  cancelado: "Cancelamento em andamento",
};
export const ENVIO_CURTO: Record<SituacaoEnvio, string> = {
  aguardando: "Aguardando",
  despachado: "Despachado",
  entregue: "Entregue",
  nao_entregue: "Não entregue",
  devolucao: "Devolução",
  cancelado: "Cancelando",
};

export const ehSituacaoEnvio = (v: unknown): v is SituacaoEnvio => typeof v === "string" && Object.prototype.hasOwnProperty.call(NOME_ENVIO, v);

// Mercado Livre: status e substatus do envio (/shipments/{id})
const ML_PASSO: Record<string, string> = {
  ready_to_print: "etiqueta para imprimir",
  printed: "etiqueta impressa",
  ready_for_pickup: "pronto para a coleta",
  ready_for_dropoff: "pronto para levar à agência",
  in_packing_list: "na lista de coleta",
  in_warehouse: "no centro de distribuição",
  picked_up: "coletado",
  in_hub: "no centro de distribuição",
  out_for_delivery: "saiu para entrega",
  soon_deliver: "chega em breve",
  waiting_for_withdrawal: "aguardando retirada pelo comprador",
  delayed: "atrasado",
  receiver_absent: "destinatário ausente",
  returning_to_sender: "voltando para você",
  returning_to_hub: "voltando ao centro de distribuição",
  stolen: "extraviado",
  lost: "extraviado",
  damaged: "avariado",
};
export function envioMl(status?: string | null, substatus?: string | null): Envio | null {
  const passo = ML_PASSO[String(substatus ?? "").toLowerCase()];
  switch (String(status ?? "").toLowerCase()) {
    case "pending":
      return { situacao: "aguardando", detalhe: passo ?? "pendente" };
    case "handling":
      return { situacao: "aguardando", detalhe: passo ?? "em preparação" };
    case "ready_to_ship":
      return { situacao: "aguardando", detalhe: passo ?? "pronto para enviar" };
    case "shipped":
      return { situacao: "despachado", detalhe: passo ?? "a caminho" };
    case "delivered":
      return { situacao: "entregue", detalhe: "entregue" };
    case "not_delivered":
      return { situacao: "nao_entregue", detalhe: passo ?? "não entregue" };
    case "cancelled":
      return { situacao: "cancelado", detalhe: "envio cancelado" };
    default:
      return null;
  }
}

// Shopee: order_status do pedido
export function envioShopee(status?: string | null): Envio | null {
  switch (String(status ?? "").toUpperCase()) {
    case "INVOICE_PENDING":
      return { situacao: "aguardando", detalhe: "aguardando nota fiscal" };
    case "READY_TO_SHIP":
      return { situacao: "aguardando", detalhe: "pronto para enviar" };
    case "PROCESSED":
      return { situacao: "aguardando", detalhe: "etiqueta gerada" };
    case "RETRY_SHIP":
      return { situacao: "aguardando", detalhe: "novo envio" };
    case "SHIPPED":
      return { situacao: "despachado", detalhe: "a caminho" };
    case "TO_CONFIRM_RECEIVE":
      return { situacao: "entregue", detalhe: "entregue, aguardando a confirmação do comprador" };
    case "COMPLETED":
      return { situacao: "entregue", detalhe: "concluído" };
    case "TO_RETURN":
      return { situacao: "devolucao", detalhe: "devolução" };
    case "IN_CANCEL":
      return { situacao: "cancelado", detalhe: "cancelamento em andamento" };
    default:
      return null;
  }
}

// TikTok Shop: status do pedido
export function envioTikTok(status?: string | null): Envio | null {
  switch (String(status ?? "").toUpperCase()) {
    case "ON_HOLD":
      return { situacao: "aguardando", detalhe: "em espera" };
    case "AWAITING_SHIPMENT":
      return { situacao: "aguardando", detalhe: "aguardando envio" };
    case "AWAITING_COLLECTION":
      return { situacao: "aguardando", detalhe: "aguardando coleta" };
    case "PARTIALLY_SHIPPING":
      return { situacao: "despachado", detalhe: "enviado em parte" };
    case "IN_TRANSIT":
      return { situacao: "despachado", detalhe: "a caminho" };
    case "DELIVERED":
      return { situacao: "entregue", detalhe: "entregue" };
    case "COMPLETED":
      return { situacao: "entregue", detalhe: "concluído" };
    default:
      return null;
  }
}
