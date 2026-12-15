"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { diaBrasilia, type PendenteCriador } from "@/lib/criador";

// Botões que descobrem o @ do criador das vendas de afiliado da TikTok. O servidor usa a lista oficial de pedidos de afiliado da TikTok
// (traz o @ exato) e, sem essa permissão, cruza os pedidos de cada dia com os relatórios de vídeos e LIVEs da loja (ver
// /api/tiktok/criadores). O que não der para confirmar fica sem @: o app não chuta. Aqui a tela chama dia a dia.
// Três jeitos de rodar: "Identificar criadores" (só os dias com pedido sem @), "Refazer todos" (todos os dias do período da tela)
// e "Reprocessar de … até …" (os dias que a pessoa escolher, mesmo fora do período da tela; um dia só = mesma data nos dois campos).
type Resposta = { dia: string; afiliados: number; analisados: number; certos: number; provaveis: number; semDado: number; limpos?: number; relato: string[]; parou: string };
type Resultado = { quando: string; varios: boolean; afiliados: number; certos: number; provaveis: number; semDado: number; limpos: number; dias: number; restantes: number; parou: boolean; relato: string; erro: string };

const DIAS_POR_VEZ = 14;
const LIMITE_INTERVALO = 40; // (loja, dia) por rodada quando a pessoa escolhe de uma data a outra
const MAX_DIAS_INTERVALO = 93; // no máximo ~3 meses de uma vez
const dataBR = (d: string) => d.split("-").reverse().join("/");
// Dias de "de" até "ate" (AAAA-MM-DD, inclusive), do mais novo para o mais antigo
const diasEntre = (de: string, ate: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${ate}T12:00:00Z`); t >= Date.parse(`${de}T12:00:00Z`); t -= 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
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
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const id = useId();
  const parar = useRef(false);
  // Dias que já foram tentados nesta tela: dia sem dado da TikTok continua "pendente" e não pode travar a fila
  const tentados = useRef(new Set<string>());
  const vendas = pendentes.reduce((t, x) => t + x.n, 0);
  const lojasDia = lojas.length > 0 ? lojas : Array.from(new Set([...todos, ...pendentes].map((p) => p.loja)));
  const hoje = diaBrasilia(new Date().toISOString());

  // Roda a identificação, um (loja, dia) por vez.
  // refazer = confere de novo TODOS os pedidos de afiliado do dia (inclusive os já identificados) e apaga o @ que a TikTok não confirma.
  // lembrar = guarda os dias já tentados para a próxima rodada continuar de onde parou; quando todos já foram tentados, recomeça.
  async function rodar(base: PendenteCriador[], refazer: boolean, prefixo: string, lembrar: boolean, quando = "", limite = DIAS_POR_VEZ) {
    if (rodando || base.length === 0) return;
    let fila = base;
    if (lembrar) {
      fila = base.filter((p) => !tentados.current.has(prefixo + chave(p)));
      if (fila.length === 0) {
        Array.from(tentados.current).forEach((t) => t.startsWith(prefixo) && tentados.current.delete(t));
        fila = base;
      }
    }
    const alvo = fila.slice(0, limite);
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
      setResultado({ quando, varios: quando.includes(" a "), afiliados: acum.afiliados, certos: acum.certos, provaveis: acum.provaveis, semDado: acum.semDado, limpos: acum.limpos, dias: acum.dias, restantes: fila.length - feitos, parou: parar.current, relato: acum.relato.join("\n"), erro: acum.erro });
      aoTerminar();
    }
  }

  const identificar = (refazer: boolean) => rodar(refazer ? todos : pendentes, refazer, refazer ? "r|" : "p|", true);

  // Reprocessa os dias de "de" até "até" (todas as lojas da TikTok da tela), mesmo que estejam fora do período mostrado
  const semResultado = { afiliados: 0, certos: 0, provaveis: 0, semDado: 0, limpos: 0, dias: 0, restantes: 0, parou: false, relato: "" };
  function reprocessar() {
    if (!de || rodando || lojasDia.length === 0) return;
    const fim = ate || de;
    const dias = Math.round((Date.parse(fim) - Date.parse(de)) / 86_400_000) + 1;
    const erro = de > hoje || fim > hoje ? "Escolha datas até hoje." : fim < de ? "A data final é antes da inicial." : dias > MAX_DIAS_INTERVALO ? `Escolha no máximo ${MAX_DIAS_INTERVALO} dias de cada vez.` : "";
    if (erro) {
      setResultado({ ...semResultado, quando: "", varios: false, erro });
      return;
    }
    const base = diasEntre(de, fim).flatMap((dia) => lojasDia.map((loja) => ({ loja, dia, n: 0 })));
    // A memória dos dias tentados vale só para este intervalo: outro intervalo começa do zero
    void rodar(base, true, `d|${de}|${fim}|`, true, de === fim ? dataBR(de) : `${dataBR(de)} a ${dataBR(fim)}`, LIMITE_INTERVALO);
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
              <div className="grid w-full grid-cols-2 items-end gap-2 sm:w-auto sm:grid-cols-[10.5rem_10.5rem_auto]">
                <div className="min-w-0">
                  <label className="label" htmlFor={`${id}-de`}>Reprocessar de</label>
                  <input id={`${id}-de`} type="date" className="input" value={de} max={hoje} onChange={(e) => escolherDe(e.target.value)} />
                </div>
                <div className="min-w-0">
                  <label className="label" htmlFor={`${id}-ate`}>até</label>
                  <input id={`${id}-ate`} type="date" className="input" value={ate} min={de || undefined} max={hoje} onChange={(e) => setAte(e.target.value)} />
                </div>
                <button type="button" className="btn-ghost col-span-2 sm:col-span-1" disabled={!de} title="Confere de novo o criador de todos os pedidos de afiliado dos dias escolhidos e apaga o @ que a TikTok não confirmar" onClick={reprocessar}>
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
              <span className="text-slate-600">{resultado.quando && resultado.afiliados === 0 ? `Nenhum pedido de afiliado ${resultado.varios ? "nesse período" : "nesse dia"} nas vendas importadas. ` : "Nada para analisar. "}</span>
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
