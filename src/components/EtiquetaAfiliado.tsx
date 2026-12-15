import { situacaoAfiliado } from "@/lib/criador";

// Etiqueta de uma venda de afiliado na lista de Pedidos: de onde veio (LIVE, Vídeo, Vitrine ou só "Afiliado") e o @ do criador.
// Quando a TikTok ainda não disse quem foi, mostra "sem @" em vez de deixar em branco.

const COR: Record<string, string> = {
  live: "bg-rose-100 text-rose-700",
  video: "bg-sky-100 text-sky-700",
  vitrine: "bg-emerald-100 text-emerald-700",
  anuncio: "bg-amber-100 text-amber-800",
  afiliado: "bg-violet-100 text-violet-700",
  amostra: "bg-slate-200 text-slate-600",
  outro: "bg-slate-200 text-slate-700",
};

type Props = {
  venda: { mp?: string; origem: string; afiliado: number; criador: string };
  parte?: "tudo" | "origem" | "criador"; // só a etiqueta da origem, só o @ ou os dois
  className?: string;
};

export default function EtiquetaAfiliado({ venda, parte = "tudo", className = "" }: Props) {
  const s = situacaoAfiliado(venda);
  const mostraOrigem = parte !== "criador" && !!s.origem;
  const mostraCriador = parte !== "origem" && !!s.criador;
  if (!mostraOrigem && !mostraCriador) return null;
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle ${className}`}>
      {mostraOrigem && (
        <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${COR[s.tom] ?? COR.outro}`}>
          {s.tom === "live" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500" aria-hidden="true" />}
          {s.origem}
        </span>
      )}
      {mostraCriador && (
        <span
          className={`min-w-0 truncate ${s.criadorTipo === "certo" ? "font-semibold text-slate-700" : "font-medium text-amber-700"}`}
          title={s.criadorTipo === "certo" ? "Criador identificado" : s.criadorTipo === "provavel" ? "Provável: mais de um criador vendeu nesse dia e a TikTok não diz qual fechou este pedido" : "A TikTok não disse quem foi o criador deste pedido"}
        >
          {s.criador}
        </span>
      )}
    </span>
  );
}
