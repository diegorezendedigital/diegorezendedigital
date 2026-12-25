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

const PONTO: Record<SituacaoEnvio, string> = {
  aguardando: "bg-amber-500",
  despachado: "bg-sky-500",
  entregue: "bg-emerald-500",
  nao_entregue: "bg-red-500",
  devolucao: "bg-red-500",
  cancelado: "bg-slate-400",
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
      <span className="text-[10px] text-slate-400" title="O marketplace ainda não informou o envio deste pedido. Ele aparece depois de Reprocessar pedidos.">
        —
      </span>
    );
  const titulo = `${NOME_ENVIO[envio]}${detalhe ? `: ${detalhe}` : ""}${em ? ` (lido em ${quando(em)})` : ""}`;
  // Na tabela, pequeno: bolinha da cor + nome curto; no painel do pedido, o nome inteiro
  if (!completo)
    return (
      <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-1.5 text-[10px] font-medium leading-[18px] ring-1 ring-inset ${COR[envio]}`} title={titulo}>
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${PONTO[envio]}`} aria-hidden="true" />
        <span className="truncate">{ENVIO_CURTO[envio]}</span>
      </span>
    );
  return (
    <span className={`inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${COR[envio]}`} title={titulo}>
      <span className="truncate">{NOME_ENVIO[envio]}</span>
    </span>
  );
}
