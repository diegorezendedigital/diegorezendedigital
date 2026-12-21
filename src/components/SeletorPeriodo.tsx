"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

// Escolhe um período em UM calendário só: toca na data inicial e, em seguida, na data final.
// A inicial já vale na hora como um dia só (se parar aí, fica um dia); a segunda toque fecha o calendário.
// Se a segunda data for antes da primeira, o calendário inverte sozinho. Tocar no mesmo dia duas vezes
// (ou em "Só esse dia") deixa um dia só. O calendário abre embaixo do campo (sem janela flutuante),
// para não ser cortado nem sair da tela do celular.
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const BANDA = "#DCEFF6"; // brand-light: faixa entre a primeira e a última data
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (a: number, m: number, d: number) => `${a}-${pad(m + 1)}-${pad(d)}`; // m: 0 a 11
const diasNoMes = (a: number, m: number) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
const primeiroDiaSemana = (a: number, m: number) => new Date(Date.UTC(a, m, 1)).getUTCDay(); // 0 = domingo
const hojeSP = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const mesDe = (d: string): [number, number] => [Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1];
const extenso = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const nomeMes = (a: number, m: number) => {
  const t = new Date(Date.UTC(a, m, 1)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const curto = (d: string) => d.split("-").reverse().slice(0, 2).join("/"); // 05/12
const dataBR = (d: string) => d.split("-").reverse().join("/"); // 05/12/2026
// "05/12 a 10/12/2026" quando é o mesmo ano (cabe melhor no celular); com anos diferentes, as duas datas completas
const textoPeriodo = (de: string, ate: string) => (!ate || ate === de ? dataBR(de) : de.slice(0, 4) === ate.slice(0, 4) ? `${curto(de)} a ${dataBR(ate)}` : `${dataBR(de)} a ${dataBR(ate)}`);

export default function SeletorPeriodo({
  de,
  ate,
  onChange,
  max,
  min,
  vazio = "Escolher período",
  acao,
  className = "",
}: {
  de: string; // AAAA-MM-DD, ou "" sem data
  ate: string; // AAAA-MM-DD, ou "" sem data
  onChange: (de: string, ate: string) => void;
  max?: string; // último dia que dá para escolher (ex.: hoje)
  min?: string; // primeiro dia que dá para escolher
  vazio?: string; // texto do campo quando não há datas
  acao?: ReactNode; // botão ao lado do campo (ex.: "Reprocessar"); o calendário abre embaixo dos dois
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [fase, setFase] = useState<"inicio" | "fim">("inicio");
  const [mes, setMes] = useState<[number, number]>(() => mesDe(ate || de || max || hojeSP()));
  const [passando, setPassando] = useState(""); // dia sob o mouse (só no computador): mostra a faixa antes de escolher a data final
  const raiz = useRef<HTMLDivElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const idPainel = useId();

  const fechar = () => {
    setAberto(false);
    setFase("inicio");
    setPassando("");
  };

  // Fecha ao tocar fora ou com Esc
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) fechar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  // No celular o calendário abre embaixo do campo: rola o mínimo para ele aparecer inteiro
  useEffect(() => {
    if (aberto) painel.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [aberto]);

  function alternar() {
    if (aberto) return fechar();
    setMes(mesDe(ate || de || max || hojeSP()));
    setFase("inicio");
    setPassando("");
    setAberto(true);
  }

  function escolher(d: string) {
    if (fase === "inicio" || !de) {
      onChange(d, d);
      setFase("fim");
      return;
    }
    const [a, b] = d < de ? [d, de] : [de, d];
    onChange(a, b);
    fechar();
  }

  const [ma, mm] = mes;
  const [pa, pm] = mm === 0 ? [ma - 1, 11] : [ma, mm - 1];
  const [na, nm] = mm === 11 ? [ma + 1, 0] : [ma, mm + 1];
  const anteriorOk = !min || iso(pa, pm, diasNoMes(pa, pm)) >= min;
  const proximoOk = !max || iso(na, nm, 1) <= max;
  const hoje = hojeSP();
  // Faixa mostrada: a escolhida ou, enquanto espera a data final (no computador), a que o mouse está apontando
  const [fa, fb] = fase === "fim" && passando && de ? (passando < de ? [passando, de] : [de, passando]) : [de, ate || de];

  return (
    <div ref={raiz} className={className}>
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" className="input flex min-w-[11rem] flex-1 items-center justify-between gap-2 text-left" aria-expanded={aberto} aria-controls={idPainel} onClick={alternar}>
          <span className={`truncate ${de ? "" : "text-slate-400"}`}>{de ? textoPeriodo(de, ate) : vazio}</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" />
            <path d="M3 8.5h14M7 2.5v3M13 2.5v3" />
          </svg>
        </button>
        {acao}
      </div>
      {aberto && (
        <div ref={painel} id={idPainel} role="dialog" aria-label="Escolher período" className="mt-2 w-full rounded-2xl border border-slate-200 bg-white p-2 shadow-card sm:max-w-[20rem]">
          <div className="mb-1 flex items-center justify-between">
            <button type="button" aria-label="Mês anterior" className="h-8 w-8 rounded-full text-lg leading-none text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent" disabled={!anteriorOk} onClick={() => setMes([pa, pm])}>
              ‹
            </button>
            <span className="text-sm font-semibold text-slate-800">{nomeMes(ma, mm)}</span>
            <button type="button" aria-label="Próximo mês" className="h-8 w-8 rounded-full text-lg leading-none text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent" disabled={!proximoOk} onClick={() => setMes([na, nm])}>
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400" aria-hidden="true">
            {SEMANA.map((s, i) => (
              <span key={i} className="py-1">{s}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setPassando("")}>
            {Array.from({ length: primeiroDiaSemana(ma, mm) }, (_, i) => (
              <div key={`v${i}`} />
            ))}
            {Array.from({ length: diasNoMes(ma, mm) }, (_, i) => {
              const d = iso(ma, mm, i + 1);
              const bloqueado = (!!max && d > max) || (!!min && d < min);
              const ehIni = !!fa && d === fa;
              const ehFim = !!fb && d === fb;
              const marcado = ehIni || ehFim;
              const dentro = !!fa && !!fb && d > fa && d < fb;
              const fundo = dentro ? BANDA : ehIni && fb !== fa ? `linear-gradient(to right, transparent 50%, ${BANDA} 50%)` : ehFim && fb !== fa ? `linear-gradient(to left, transparent 50%, ${BANDA} 50%)` : undefined;
              return (
                <div key={d} className="flex justify-center" style={fundo ? { background: fundo } : undefined}>
                  <button
                    type="button"
                    disabled={bloqueado}
                    aria-label={extenso(d)}
                    aria-pressed={marcado}
                    className={`h-9 w-9 rounded-full text-sm transition-colors ${marcado ? "bg-brand font-semibold text-white" : bloqueado ? "text-slate-300" : `${d === hoje ? "font-bold text-brand" : "text-slate-800"} hover:bg-brand-light`}`}
                    onClick={() => escolher(d)}
                    onMouseEnter={() => setPassando(d)}
                  >
                    {i + 1}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-1.5 flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <span>{fase === "inicio" ? "Toque na data inicial" : "Agora toque na data final"}</span>
            {fase === "fim" && (
              <button type="button" className="font-medium text-brand" onClick={fechar}>
                Só esse dia
              </button>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
