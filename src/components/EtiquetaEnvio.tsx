import { ENVIO_CURTO, NOME_ENVIO } from "@/lib/envio";
import type { SituacaoEnvio } from "@/lib/envio";

// Cor só para a situação: aguardando (âmbar), despachado (azul), entregue (verde), problema (vermelho)
const COR: Record<SituacaoEnvio, string> = {
  aguardando: "bg-amber-50 text-amber-800 ring-amber-200",
  despachado: "bg-sky-50 text-sky-800 ring-sky-200",
  entregue: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  nao_entregue: "bg-red-50 text-red-700 ring-red-200",
  devolucao: "bg-red-50 text-red-700 ring-red-200",
  cancelado: "bg-slate-100 text-slate-600 ring-slate-200",
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

/** Situação de envio do pedido. completo: nome inteiro (no painel do pedido); senão, o curto (na tabela). */
export default function EtiquetaEnvio({
  envio,
  detalhe,
  em,
  completo = false,
}: {
  envio: SituacaoEnvio | null;
  detalhe?: string;
  em?: string;
  completo?: boolean;
}) {
  if (!envio)
    return (
      <span className="text-[11px] text-slate-400" title="O marketplace ainda não informou o envio deste pedido. Ele aparece depois de Reprocessar pedidos.">
        sem envio
      </span>
    );
  const titulo = `${NOME_ENVIO[envio]}${detalhe ? `: ${detalhe}` : ""}${em ? ` (lido em ${quando(em)})` : ""}`;
  return (
    <span className={`inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${COR[envio]}`} title={titulo}>
      <span className="truncate">{completo ? NOME_ENVIO[envio] : ENVIO_CURTO[envio]}</span>
    </span>
  );
}
