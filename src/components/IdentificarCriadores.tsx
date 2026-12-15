"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { diaBrasilia, type PendenteCriador } from "@/lib/criador";

// Botões que descobrem o @ do criador das vendas de afiliado da TikTok. O servidor usa a lista oficial de pedidos de afiliado da TikTok
// (traz o @ exato) e, sem essa permissão, cruza os pedidos de cada dia com os relatórios de vídeos e LIVEs da loja (ver
// /api/tiktok/criadores). O que não der para confirmar fica sem @: o app não chuta. Aqui a tela chama dia a dia.
// Três jeitos de rodar, cada um em um clique só (dá para parar no meio):
//  - "Reprocessar todos sem @": os dias de todos os pedidos sem @ (ou só com palpite); mexe só nesses pedidos
//  - "Refazer todos": todos os dias de afiliado do período da tela; confere de novo inclusive os já identificados
//  - "Reprocessar de … até …": os dias que a pessoa escolher, mesmo fora do período da tela
// A lógica fica num controlador (useIdentificarCriadores) para o painel e o botão do card "Sem @ identificado" mostrarem o mesmo andamento.
type Resposta = { dia: string; afiliados: number; analisados: number; certos: number; provaveis: number; semDado: number; limpos?: number; relato: string[]; parou: string };
type Origem = "sem" | "todos" | "intervalo";
type Resultado = { origem: Origem; quando: string; varios: boolean; afiliados: number; certos: number; provaveis: number; semDado: number; limpos: number; dias: number; restantes: number; parou: boolean; relato: string; erro: string };

const LIMITE_RODADA = 150; // (loja, dia) por clique; lista maior roda em rodadas e o clique seguinte continua de onde parou
const MAX_DIAS_INTERVALO = 93; // no máximo ~3 meses de uma vez
const dataBR = (d: string) => d.split("-").reverse().join("/");
const chave = (p: PendenteCriador) => `${p.loja}|${p.dia}`;
// Dias de "de" até "ate" (AAAA-MM-DD, inclusive), do mais novo para o mais antigo
const diasEntre = (de: string, ate: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${ate}T12:00:00Z`); t >= Date.parse(`${de}T12:00:00Z`); t -= 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const dias = (n: number) => (n === 1 ? "dia" : "dias");

export type DadosCriadores = {
  pendentes: PendenteCriador[]; // dias com pedido sem @ (ou só com palpite)
  todos?: PendenteCriador[]; // todos os dias com venda de afiliado (para "Refazer todos")
  lojas?: string[]; // lojas da TikTok que "Reprocessar de … até …" confere (vazio: as lojas que aparecem nos dias acima)
  nomeLoja: (id: string) => string;
  aoTerminar: () => void;
};

export function useIdentificarCriadores({ pendentes, todos = [], lojas = [], nomeLoja, aoTerminar }: DadosCriadores) {
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [fracao, setFracao] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiou, setCopiou] = useState(false);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const parar = useRef(false);
  // Só para listas muito longas (mais que LIMITE_RODADA): guarda o que já foi tentado para o clique seguinte continuar de onde parou
  const tentados = useRef(new Set<string>());
  const vendas = pendentes.reduce((t, x) => t + x.n, 0);
  const lojasDia = lojas.length > 0 ? lojas : Array.from(new Set([...todos, ...pendentes].map((p) => p.loja)));
  const hoje = diaBrasilia(new Date().toISOString());

  const esquecer = (prefixo: string) => Array.from(tentados.current).forEach((t) => t.startsWith(prefixo) && tentados.current.delete(t));

  // Roda a identificação, um (loja, dia) por vez, na ordem da lista.
  // refazer = confere de novo TODOS os pedidos de afiliado do dia (inclusive os já identificados) e apaga o @ que a TikTok não confirma.
  async function rodar(base: PendenteCriador[], refazer: boolean, prefixo: string, origem: Origem, quando = "") {
    if (rodando || base.length === 0) return;
    const longa = base.length > LIMITE_RODADA;
    let fila = base;
    if (longa) {
      fila = base.filter((p) => !tentados.current.has(prefixo + chave(p)));
      if (fila.length === 0) {
        esquecer(prefixo);
        fila = base;
      }
    } else {
      esquecer(prefixo);
    }
    const alvo = fila.slice(0, LIMITE_RODADA);
    const varias = new Set(alvo.map((a) => a.loja)).size > 1;
    parar.current = false;
    setRodando(true);
    setResultado(null);
    setFracao(0);
    const acum = { afiliados: 0, certos: 0, provaveis: 0, semDado: 0, limpos: 0, dias: 0, relato: [] as string[], erro: "" };
    let feitos = 0;
    try {
      for (const a of alvo) {
        if (parar.current) break;
        setProgresso(`Dia ${feitos + 1} de ${alvo.length} (${dataBR(a.dia)}${varias ? ` · ${nomeLoja(a.loja) || a.loja}` : ""})…`);
        const cab = `=== ${nomeLoja(a.loja) || a.loja} · ${dataBR(a.dia)} ===`;
        if (longa) tentados.current.add(prefixo + chave(a));
        try {
          const r = await apiFetch<Resposta>("/api/tiktok/criadores", { method: "POST", body: JSON.stringify({ shop_id: a.loja, dia: a.dia, ...(refazer ? { refazer: true } : {}) }) });
          acum.afiliados += r.afiliados ?? 0;
          acum.certos += r.certos;
          acum.provaveis += r.provaveis;
          acum.semDado += r.semDado;
          acum.limpos += r.limpos ?? 0;
          acum.dias += 1;
          acum.relato.push(cab, ...(r.relato ?? []), r.parou ? `(${r.parou})` : "", "");
        } catch (e) {
          acum.erro = mensagemErro(e);
          acum.relato.push(cab, `ERRO: ${acum.erro}`, "");
        }
        feitos += 1;
        setFracao(feitos / alvo.length);
      }
    } finally {
      setRodando(false);
      setProgresso("");
      setResultado({ origem, quando, varios: quando.includes(" a "), afiliados: acum.afiliados, certos: acum.certos, provaveis: acum.provaveis, semDado: acum.semDado, limpos: acum.limpos, dias: acum.dias, restantes: fila.length - feitos, parou: parar.current, relato: acum.relato.join("\n"), erro: acum.erro });
      aoTerminar();
    }
  }

  const reprocessarSemArroba = () => rodar(pendentes, false, "p|", "sem");
  const refazerTodos = () => rodar(todos, true, "r|", "todos");

  // Reprocessa os dias de "de" até "até" (todas as lojas da TikTok da tela), mesmo que estejam fora do período mostrado
  function reprocessarIntervalo() {
    if (!de || rodando || lojasDia.length === 0) return;
    const fim = ate || de;
    const n = Math.round((Date.parse(fim) - Date.parse(de)) / 86_400_000) + 1;
    const erro = de > hoje || fim > hoje ? "Escolha datas até hoje." : fim < de ? "A data final é antes da inicial." : n > MAX_DIAS_INTERVALO ? `Escolha no máximo ${MAX_DIAS_INTERVALO} dias de cada vez.` : "";
    if (erro) {
      setResultado({ origem: "intervalo", quando: "", varios: false, afiliados: 0, certos: 0, provaveis: 0, semDado: 0, limpos: 0, dias: 0, restantes: 0, parou: false, relato: "", erro });
      return;
    }
    const base = diasEntre(de, fim).flatMap((dia) => lojasDia.map((loja) => ({ loja, dia, n: 0 })));
    // A memória (só para lista muito longa) vale só para este intervalo: outro intervalo começa do zero
    void rodar(base, true, `d|${de}|${fim}|`, "intervalo", de === fim ? dataBR(de) : `${dataBR(de)} a ${dataBR(fim)}`);
  }
  // Escolher a data inicial já preenche a final (um dia só); a pessoa só mexe na final se quiser mais dias
  function escolherDe(v: string) {
    setDe(v);
    if (v && (!ate || ate < v)) setAte(v);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(resultado?.relato ?? "");
      setCopiou(true);
      setTimeout(() => setCopiou(false), 2500);
    } catch {
      /* navegador sem permissão para copiar: o texto continua na tela */
    }
  }

  return { rodando, progresso, fracao, resultado, copiou, de, ate, setAte, escolherDe, vendas, pendentes, todos, lojasDia, hoje, pararAgora: () => { parar.current = true; }, reprocessarSemArroba, refazerTodos, reprocessarIntervalo, copiar };
}

export type ControleCriadores = ReturnType<typeof useIdentificarCriadores>;

function Barra({ fracao }: { fracao: number }) {
  return (
    <div className="h-2 min-w-[48px] flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracao * 100)}>
      <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${Math.max(4, fracao * 100)}%` }} />
    </div>
  );
}

// O resumo do que aconteceu na última rodada
function TextoResultado({ r }: { r: Resultado }) {
  return (
    <>
      {r.quando && <span className="font-semibold text-slate-800">{r.quando}: </span>}
      {r.certos > 0 && <span className="font-medium text-emerald-700">{r.certos} {r.certos === 1 ? "identificado com certeza" : "identificados com certeza"}. </span>}
      {r.provaveis > 0 && <span className="font-medium text-amber-700">{r.provaveis} {r.provaveis === 1 ? "provável" : "prováveis"} (mais de um criador possível). </span>}
      {r.semDado > 0 && <span className="font-medium text-slate-700">{r.semDado} {r.semDado === 1 ? "ficou" : "ficaram"} sem @ (os números da TikTok não fecham com certeza, ou o relatório do dia ainda não saiu). </span>}
      {r.limpos > 0 && <span className="font-medium text-slate-700">{r.limpos} {r.limpos === 1 ? "@ antigo sem confirmação foi apagado" : "@ antigos sem confirmação foram apagados"}. </span>}
      {r.certos + r.provaveis + r.semDado === 0 && !r.erro && (
        <span className="text-slate-600">{r.quando && r.afiliados === 0 ? `Nenhum pedido de afiliado ${r.varios ? "nesse período" : "nesse dia"} nas vendas importadas. ` : "Nada para analisar. "}</span>
      )}
      {r.restantes > 0 && (
        <span className="text-slate-600">{r.parou ? `Parou antes do fim (${r.restantes} ${dias(r.restantes)} sem conferir). ` : `Ficaram ${r.restantes} ${dias(r.restantes)} para a próxima rodada. Clique de novo para continuar. `}</span>
      )}
      {r.erro && <span className="text-red-700">{r.erro}</span>}
    </>
  );
}

// Painel completo: os três botões, o andamento, o resultado e o relatório técnico
export function PainelCriadores({ controle: c, className = "" }: { controle: ControleCriadores; className?: string }) {
  const id = useId();
  const r = c.resultado;
  if (c.vendas === 0 && c.todos.length === 0 && c.lojasDia.length === 0 && !c.rodando && !r) return null;

  return (
    <div className={`space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm ${className}`}>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        {c.rodando ? (
          <button type="button" className="btn-ghost" onClick={c.pararAgora}>Parar</button>
        ) : (
          <>
            {c.pendentes.length > 0 && (
              <button type="button" className="btn" title="Confere de novo, dia por dia, todos os pedidos de afiliado sem @ (ou só com palpite) e apaga os palpites que a TikTok não confirmar" onClick={c.reprocessarSemArroba}>
                Reprocessar todos sem @{c.vendas > 0 ? ` (${c.vendas})` : ""}
              </button>
            )}
            {c.todos.length > 0 && (
              <button type="button" className="btn-ghost" title="Confere de novo o criador de todos os pedidos de afiliado do período, inclusive os já identificados, e apaga o @ que a TikTok não confirmar" onClick={c.refazerTodos}>
                Refazer todos
              </button>
            )}
            {c.lojasDia.length > 0 && (
              <div className="grid w-full grid-cols-2 items-end gap-2 sm:w-auto sm:grid-cols-[10.5rem_10.5rem_auto]">
                <div className="min-w-0">
                  <label className="label" htmlFor={`${id}-de`}>Reprocessar de</label>
                  <input id={`${id}-de`} type="date" className="input" value={c.de} max={c.hoje} onChange={(e) => c.escolherDe(e.target.value)} />
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor={`${id}-ate`}>até</label>
                  <input id={`${id}-ate`} type="date" className="input" value={c.ate} min={c.de || undefined} max={c.hoje} onChange={(e) => c.setAte(e.target.value)} />
                </div>
                <button type="button" className="btn-ghost col-span-2 sm:col-span-1" disabled={!c.de} title="Confere de novo o criador de todos os pedidos de afiliado dos dias escolhidos e apaga o @ que a TikTok não confirmar" onClick={c.reprocessarIntervalo}>
                  Reprocessar
                </button>
              </div>
            )}
          </>
        )}
        {c.rodando && (
          <div className="flex min-w-[180px] flex-1 items-center gap-2 self-center">
            <Barra fracao={c.fracao} />
            <span className="text-xs text-slate-600">{c.progresso}</span>
          </div>
        )}
        {!c.rodando && !r && <span className="hidden self-center text-xs text-slate-500 sm:inline">A TikTok não informa o criador no pedido: o app usa a lista oficial de afiliados (quando liberada) ou cruza os pedidos do dia com os vídeos e LIVEs da loja. Sem certeza, deixa sem @. Também roda sozinho toda manhã.</span>}
      </div>
      {r && !c.rodando && (
        <div className="space-y-1">
          <p>
            <TextoResultado r={r} />
          </p>
          {r.relato && (
            <details className="text-xs text-slate-600">
              <summary className="cursor-pointer font-medium">Relatório técnico (o que a TikTok respondeu)</summary>
              <div className="mt-2">
                <button type="button" className="btn-ghost mb-2" onClick={c.copiar}>{c.copiou ? "Copiado!" : "Copiar relatório"}</button>
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-white p-2">{r.relato}</pre>
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// Botão do card "Sem @ identificado" (mesmo controlador do painel): reprocessa todos os dias com pedido sem @ e mostra o andamento ali mesmo.
// linha = versão em uma linha só, para a tabela do computador.
export function ReprocessarSemArroba({ controle: c, className = "", linha = false }: { controle: ControleCriadores; className?: string; linha?: boolean }) {
  if (c.rodando) {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        {!linha && <Barra fracao={c.fracao} />}
        <span className="min-w-0 truncate text-xs font-normal text-slate-600">{c.progresso}</span>
        <button type="button" className="btn-ghost shrink-0 !px-3 !py-1 text-xs" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); c.pararAgora(); }}>Parar</button>
      </div>
    );
  }
  const r = c.resultado?.origem === "sem" ? c.resultado : null;
  if (c.pendentes.length === 0 && !r) return null;
  return (
    <div className={className}>
      {c.pendentes.length > 0 && (
        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" title="Confere de novo, dia por dia, todos os pedidos sem @ (ou só com palpite) e apaga os palpites que a TikTok não confirmar" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); c.reprocessarSemArroba(); }}>
          Reprocessar todos sem @
        </button>
      )}
      {r && !linha && (
        <p className="mt-1.5 text-xs font-normal">
          <TextoResultado r={r} />
        </p>
      )}
    </div>
  );
}

export default function IdentificarCriadores({ className = "", ...dados }: DadosCriadores & { className?: string }) {
  const controle = useIdentificarCriadores(dados);
  return <PainelCriadores controle={controle} className={className} />;
}
