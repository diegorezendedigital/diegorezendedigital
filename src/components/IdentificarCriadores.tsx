"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { diaBrasilia, type PendenteCriador } from "@/lib/criador";

// Botões que descobrem o @ do criador das vendas de afiliado da TikTok. O servidor usa a lista oficial de pedidos de afiliado da TikTok
// (traz o @ exato) e, sem essa permissão, cruza os pedidos de cada dia com os relatórios de vídeos e LIVEs da loja (ver
// /api/tiktok/criadores). O que não der para confirmar fica sem @: o app não chuta. Aqui a tela chama dia a dia.
// Três jeitos de rodar: "Identificar criadores" (só os dias com pedido sem @), "Refazer todos" (todos os dias do período da tela)
// e "Reprocessar um dia" (o dia que a pessoa escolher, mesmo fora do período da tela).
type Resposta = { dia: string; afiliados: number; analisados: number; certos: number; provaveis: number; semDado: number; limpos?: number; relato: string[]; parou: string };
type Resultado = { quando: string; afiliados: number; certos: number; provaveis: number; semDado: number; limpos: number; dias: number; restantes: number; parou: boolean; relato: string; erro: string };

const DIAS_POR_VEZ = 14;
const dataBR = (d: string) => d.split("-").reverse().join("/");
const chave = (p: PendenteCriador) => `${p.loja}|${p.dia}`;

export default function IdentificarCriadores({
  pendentes,
  todos = [],
  lojas = [],
  nomeLoja,
  aoTerminar,
  className = "",
}: {
  pendentes: PendenteCriador[]; // dias com pedido sem @ (ou só com palpite)
  todos?: PendenteCriador[]; // todos os dias com venda de afiliado (para "Refazer todos")
  lojas?: string[]; // lojas da TikTok que o "Reprocessar um dia" confere (vazio: as lojas que aparecem nos dias acima)
  nomeLoja: (id: string) => string;
  aoTerminar: () => void;
  className?: string;
}) {
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [fracao, setFracao] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiou, setCopiou] = useState(false);
  const [diaEsc, setDiaEsc] = useState("");
  const idDia = useId();
  const parar = useRef(false);
  // Dias que já foram tentados nesta tela: dia sem dado da TikTok continua "pendente" e não pode travar a fila
  const tentados = useRef(new Set<string>());
  const vendas = pendentes.reduce((t, x) => t + x.n, 0);
  const lojasDia = lojas.length > 0 ? lojas : Array.from(new Set([...todos, ...pendentes].map((p) => p.loja)));
  const hoje = diaBrasilia(new Date().toISOString());

  // Roda a identificação, um (loja, dia) por vez.
  // refazer = confere de novo TODOS os pedidos de afiliado do dia (inclusive os já identificados) e apaga o @ que a TikTok não confirma.
  // lembrar = guarda os dias já tentados para a próxima rodada continuar de onde parou (o dia escolhido à mão sempre roda inteiro).
  async function rodar(base: PendenteCriador[], refazer: boolean, prefixo: string, lembrar: boolean, quando = "") {
    if (rodando || base.length === 0) return;
    let fila = base;
    if (lembrar) {
      fila = base.filter((p) => !tentados.current.has(prefixo + chave(p)));
      if (fila.length === 0) {
        Array.from(tentados.current).forEach((t) => t.startsWith(prefixo) && tentados.current.delete(t));
        fila = base;
      }
    }
    const alvo = fila.slice(0, DIAS_POR_VEZ);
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
        if (lembrar) tentados.current.add(prefixo + chave(a));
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
      setResultado({ quando, afiliados: acum.afiliados, certos: acum.certos, provaveis: acum.provaveis, semDado: acum.semDado, limpos: acum.limpos, dias: acum.dias, restantes: fila.length - feitos, parou: parar.current, relato: acum.relato.join("\n"), erro: acum.erro });
      aoTerminar();
    }
  }

  const identificar = (refazer: boolean) => rodar(refazer ? todos : pendentes, refazer, refazer ? "r|" : "p|", true);

  // Reprocessa o dia escolhido (todas as lojas da TikTok da tela), mesmo que ele esteja fora do período mostrado
  function reprocessarDia() {
    if (!diaEsc || rodando || lojasDia.length === 0) return;
    if (diaEsc > hoje) {
      setResultado({ quando: "", afiliados: 0, certos: 0, provaveis: 0, semDado: 0, limpos: 0, dias: 0, restantes: 0, parou: false, relato: "", erro: "Escolha um dia até hoje." });
      return;
    }
    void rodar(lojasDia.map((loja) => ({ loja, dia: diaEsc, n: 0 })), true, "d|", false, dataBR(diaEsc));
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

  if (vendas === 0 && todos.length === 0 && lojasDia.length === 0 && !rodando && !resultado) return null;

  return (
    <div className={`space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm ${className}`}>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        {rodando ? (
          <button type="button" className="btn-ghost" onClick={() => { parar.current = true; }}>Parar</button>
        ) : (
          <>
            {pendentes.length > 0 && (
              <button type="button" className="btn" onClick={() => identificar(false)}>
                Identificar criadores{vendas > 0 ? ` (${vendas} sem @)` : ""}
              </button>
            )}
            {todos.length > 0 && (
              <button type="button" className="btn-ghost" title="Confere de novo o criador de todos os pedidos de afiliado do período e apaga o @ que a TikTok não confirmar" onClick={() => identificar(true)}>
                Refazer<span className="hidden sm:inline">&nbsp;todos</span>
              </button>
            )}
            {lojasDia.length > 0 && (
              <div className="flex w-full items-end gap-2 sm:w-auto">
                <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
                  <label className="label" htmlFor={idDia}>Reprocessar um dia</label>
                  <input id={idDia} type="date" className="input" value={diaEsc} max={hoje} onChange={(e) => setDiaEsc(e.target.value)} />
                </div>
                <button type="button" className="btn-ghost shrink-0" disabled={!diaEsc} title="Confere de novo o criador de todos os pedidos de afiliado desse dia e apaga o @ que a TikTok não confirmar" onClick={reprocessarDia}>
                  Reprocessar
                </button>
              </div>
            )}
          </>
        )}
        {rodando && (
          <div className="flex min-w-[180px] flex-1 items-center gap-2 self-center">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracao * 100)}>
              <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${Math.max(4, fracao * 100)}%` }} />
            </div>
            <span className="text-xs text-slate-600">{progresso}</span>
          </div>
        )}
        {!rodando && !resultado && <span className="hidden self-center text-xs text-slate-500 sm:inline">A TikTok não informa o criador no pedido: o app usa a lista oficial de afiliados (quando liberada) ou cruza os pedidos do dia com os vídeos e LIVEs da loja. Sem certeza, deixa sem @. Também roda sozinho toda manhã.</span>}
      </div>
      {resultado && !rodando && (
        <div className="space-y-1">
          <p>
            {resultado.quando && <span className="font-semibold text-slate-800">{resultado.quando}: </span>}
            {resultado.certos > 0 && <span className="font-medium text-emerald-700">{resultado.certos} {resultado.certos === 1 ? "identificado com certeza" : "identificados com certeza"}. </span>}
            {resultado.provaveis > 0 && <span className="font-medium text-amber-700">{resultado.provaveis} {resultado.provaveis === 1 ? "provável" : "prováveis"} (mais de um criador possível). </span>}
            {resultado.semDado > 0 && <span className="font-medium text-slate-700">{resultado.semDado} {resultado.semDado === 1 ? "ficou" : "ficaram"} sem @ (os números da TikTok não fecham com certeza, ou o relatório do dia ainda não saiu). </span>}
            {resultado.limpos > 0 && <span className="font-medium text-slate-700">{resultado.limpos} {resultado.limpos === 1 ? "@ antigo sem confirmação foi apagado" : "@ antigos sem confirmação foram apagados"}. </span>}
            {resultado.certos + resultado.provaveis + resultado.semDado === 0 && !resultado.erro && (
              <span className="text-slate-600">{resultado.quando && resultado.afiliados === 0 ? "Nenhum pedido de afiliado nesse dia nas vendas importadas. " : "Nada para analisar. "}</span>
            )}
            {resultado.restantes > 0 && <span className="text-slate-600">{resultado.parou ? "Parou antes do fim." : `Ficaram ${resultado.restantes} ${resultado.restantes === 1 ? "dia" : "dias"} para a próxima rodada.`} Clique de novo para continuar. </span>}
            {resultado.erro && <span className="text-red-700">{resultado.erro}</span>}
          </p>
          {resultado.relato && (
            <details className="text-xs text-slate-600">
              <summary className="cursor-pointer font-medium">Relatório técnico (o que a TikTok respondeu)</summary>
              <div className="mt-2">
                <button type="button" className="btn-ghost mb-2" onClick={copiar}>{copiou ? "Copiado!" : "Copiar relatório"}</button>
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-white p-2">{resultado.relato}</pre>
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
