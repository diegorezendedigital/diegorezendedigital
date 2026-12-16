"use client";

import { useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { detectar, extrair, lerCsv, lerFolha, resumo, type Deteccao, type Folha, type Mapeamento } from "@/lib/importar-afiliados";

// Importa o arquivo "Pedidos de afiliados" exportado do Seller Center da TikTok: o @ de cada pedido vem DIRETO da TikTok, então fica gravado
// como confirmado (o cruzamento automático nunca mais troca) e o app mostra o quanto os @ automáticos tinham acertado.
// O arquivo é lido aqui no navegador (CSV ou Excel); só pedido, @ e origem vão para o servidor, em lotes.
type Soma = {
  recebidos: number; invalidos: number; encontrados: number; naoEncontrados: number; gravados: number; jaConfirmados: number; origemAtualizada: number;
  tinhaCerto: number; certoAcertou: number; tinhaProvavel: number; provavelIncluia: number; provavelAcertouPrimeiro: number; semPalpite: number; trocouConfirmado: number;
};
const ZERO: Soma = { recebidos: 0, invalidos: 0, encontrados: 0, naoEncontrados: 0, gravados: 0, jaConfirmados: 0, origemAtualizada: 0, tinhaCerto: 0, certoAcertou: 0, tinhaProvavel: 0, provavelIncluia: 0, provavelAcertouPrimeiro: 0, semPalpite: 0, trocouConfirmado: 0 };
const LOTE = 1000;
const MAX_BYTES = 25 * 1024 * 1024;
const num = (n: number) => n.toLocaleString("pt-BR");
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

export default function ImportarAfiliados({ aoTerminar }: { aoTerminar: () => void }) {
  const [nome, setNome] = useState("");
  const [linhas, setLinhas] = useState<string[][]>([]);
  const [det, setDet] = useState<Deteccao | null>(null);
  const [mapa, setMapa] = useState<Mapeamento | null>(null);
  const [lendo, setLendo] = useState(false);
  const [cortadoNoExcel, setCortadoNoExcel] = useState(false);
  const [erro, setErro] = useState("");
  const [importando, setImportando] = useState(false);
  const [fracao, setFracao] = useState(0);
  const [soma, setSoma] = useState<Soma | null>(null);
  const [parou, setParou] = useState(false);
  const [concluido, setConcluido] = useState(false);
  const parar = useRef(false);
  const entrada = useRef<HTMLInputElement>(null);

  const extracao = useMemo(() => (mapa && mapa.pedido >= 0 && mapa.criador >= 0 ? extrair(linhas, mapa) : null), [linhas, mapa]);
  const res = useMemo(() => (extracao ? resumo(extracao.itens) : null), [extracao]);
  const bloqueado = cortadoNoExcel || !!extracao?.cortados;

  function limpar() {
    setNome("");
    setLinhas([]);
    setDet(null);
    setMapa(null);
    setCortadoNoExcel(false);
    setErro("");
    setSoma(null);
    setParou(false);
    setConcluido(false);
    setFracao(0);
  }

  async function escolher(f: File | undefined) {
    if (!f) return;
    limpar();
    if (f.size > MAX_BYTES) {
      setErro("Arquivo grande demais (máximo 25 MB).");
      return;
    }
    setLendo(true);
    try {
      let lidas: string[][] = [];
      let perdida = 0;
      if (/\.(csv|tsv|txt)$/i.test(f.name)) lidas = lerCsv(await f.text());
      else {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        // Usa a aba em que as colunas do pedido e do @ foram achadas; senão, a maior
        let melhor = { linhas: [] as string[][], perdida: 0, ok: false };
        for (const aba of wb.SheetNames) {
          const r = lerFolha(wb.Sheets[aba] as unknown as Folha);
          const ok = !!detectar(r.linhas).mapa;
          if ((ok && !melhor.ok) || (ok === melhor.ok && r.linhas.length > melhor.linhas.length)) melhor = { linhas: r.linhas, perdida: r.precisaoPerdida, ok };
        }
        lidas = melhor.linhas;
        perdida = melhor.perdida;
      }
      const d = detectar(lidas);
      setNome(f.name);
      setLinhas(lidas);
      setDet(d);
      setMapa(d.mapa ?? { linhaCabecalho: d.linhaCabecalho, pedido: -1, criador: -1, conteudo: -1 });
      setCortadoNoExcel(perdida > 0);
    } catch (e) {
      setErro(`Não consegui ler o arquivo: ${mensagemErro(e)}`);
    } finally {
      setLendo(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  async function importar() {
    if (!extracao || importando || bloqueado || extracao.itens.length === 0) return;
    parar.current = false;
    setImportando(true);
    setSoma(null);
    setParou(false);
    setConcluido(false);
    setErro("");
    setFracao(0);
    const acum: Soma = { ...ZERO };
    let terminou = false;
    const itens = extracao.itens;
    try {
      for (let i = 0; i < itens.length; i += LOTE) {
        if (parar.current) {
          setParou(true);
          break;
        }
        const r = await apiFetch<Soma>("/api/tiktok/criadores/importar", { method: "POST", body: JSON.stringify({ linhas: itens.slice(i, i + LOTE) }) });
        (Object.keys(acum) as (keyof Soma)[]).forEach((k) => (acum[k] += Number(r[k]) || 0));
        setSoma({ ...acum });
        setFracao(Math.min(1, (i + LOTE) / itens.length));
      }
      terminou = !parar.current;
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(false);
      setConcluido(terminou);
      setSoma({ ...acum });
      if (acum.gravados > 0 || acum.origemAtualizada > 0) aoTerminar();
    }
  }

  const colunas = det?.cabecalhos ?? [];
  const opcao = (i: number) => (colunas[i]?.trim() ? `${colunas[i].trim().slice(0, 32)}` : `Coluna ${i + 1}`);
  const seletor = (rotulo: string, campo: "pedido" | "criador" | "conteudo", opcional = false) => (
    <label className="flex items-center gap-1.5 text-xs text-slate-600">
      <span className="w-14 shrink-0">{rotulo}</span>
      <select className="input !py-1 text-xs" value={mapa?.[campo] ?? -1} disabled={importando} onChange={(e) => mapa && setMapa({ ...mapa, [campo]: Number(e.target.value) })}>
        {(opcional || (mapa?.[campo] ?? -1) < 0) && <option value={-1}>{opcional ? "(nenhuma)" : "Escolha…"}</option>}
        {colunas.map((_, i) => (
          <option key={i} value={i}>{opcao(i)}</option>
        ))}
      </select>
    </label>
  );
  const amostra = extracao?.itens.slice(0, 3) ?? [];
  const precisaEscolher = !!det && (!extracao || det.confianca === "baixa");

  return (
    <details className="rounded-xl bg-white px-3 py-2 text-sm shadow-soft">
      <summary className="cursor-pointer font-medium text-slate-800">Importar arquivo do Seller Center (@ exato)</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-slate-600">
          Seller Center → Afiliados → Pedidos de afiliados → Exportar (CSV). O @ vem direto da TikTok e fica confirmado.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={entrada} type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" className="block max-w-full text-xs file:mr-2 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:shadow-soft hover:file:bg-brand-light" disabled={lendo || importando} onChange={(e) => void escolher(e.target.files?.[0])} />
          {nome && !importando && (
            <button type="button" className="text-xs text-slate-500 underline" onClick={limpar}>limpar</button>
          )}
        </div>
        {lendo && <p className="text-xs text-slate-500">Lendo o arquivo…</p>}
        {erro && <p className="text-xs text-red-700">{erro}</p>}

        {det && (
          <div className="space-y-2">
            {det.avisos.map((a) => (
              <p key={a} className="text-xs text-amber-700">{a}</p>
            ))}
            {precisaEscolher && (
              <div className="space-y-1.5 rounded-lg bg-slate-50 p-2">
                <p className="text-xs font-medium text-slate-700">{extracao ? "Confira as colunas:" : "Escolha em que coluna está cada dado:"}</p>
                {seletor("Pedido", "pedido")}
                {seletor("Criador", "criador")}
                {seletor("Origem", "conteudo", true)}
              </div>
            )}
            {extracao && res && (
              <div className="space-y-1.5">
                <p className="text-xs text-slate-700">
                  <span className="font-semibold">{num(res.pedidos)}</span> pedidos de <span className="font-semibold">{num(res.criadores)}</span> criadores
                  {res.live + res.video + res.vitrine > 0 && ` · LIVE ${num(res.live)} · vídeo ${num(res.video)} · vitrine ${num(res.vitrine)}`}
                  {res.sem > 0 && res.live + res.video + res.vitrine > 0 && ` · sem origem ${num(res.sem)}`}
                </p>
                {amostra.length > 0 && (
                  <p className="truncate text-[11px] text-slate-500">
                    {amostra.map((a) => `…${a.pedido.slice(-6)} → @${a.criador}${a.fonte ? ` (${a.fonte === "live" ? "LIVE" : a.fonte === "video" ? "vídeo" : "vitrine"})` : ""}`).join("  ·  ")}
                  </p>
                )}
                {extracao.avisos.map((a) => (
                  <p key={a} className="text-xs text-amber-700">{a}</p>
                ))}
                {!importando && !concluido && (
                  <button type="button" className="btn" disabled={bloqueado || res.pedidos === 0} onClick={() => void importar()}>
                    Importar {num(res.pedidos)} pedidos
                  </button>
                )}
                {importando && (
                  <div className="flex items-center gap-2">
                    <div className="h-2 min-w-[48px] flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracao * 100)}>
                      <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${Math.max(4, fracao * 100)}%` }} />
                    </div>
                    <button type="button" className="btn-ghost !px-3 !py-1 text-xs" onClick={() => { parar.current = true; }}>Parar</button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {soma && (
          <div className="space-y-1 text-xs">
            <p className="text-slate-800">
              {importando ? "Importando… " : parou ? "Parou no meio. " : "Pronto. "}
              <span className="font-semibold text-emerald-700">{num(soma.gravados)} pedidos gravados com o @ confirmado</span>
              {soma.jaConfirmados > 0 && ` (${num(soma.jaConfirmados)} já estavam)`}.
              {soma.naoEncontrados > 0 && ` ${num(soma.naoEncontrados)} do arquivo não estão nas vendas do app (cancelados ou de fora do período importado).`}
              {soma.invalidos > 0 && ` ${num(soma.invalidos)} linhas inválidas.`}
            </p>
            {soma.tinhaCerto + soma.tinhaProvavel > 0 && (
              <p className="text-slate-600">
                O que o app tinha deduzido antes:{" "}
                {soma.tinhaCerto > 0 && (
                  <>
                    <span className="font-medium">{pct(soma.certoAcertou, soma.tinhaCerto)}</span> dos {num(soma.tinhaCerto)} @ “certos” estavam certos
                  </>
                )}
                {soma.tinhaCerto > 0 && soma.tinhaProvavel > 0 && "; "}
                {soma.tinhaProvavel > 0 && (
                  <>
                    em {num(soma.tinhaProvavel)} “prováveis”, o criador certo estava na lista em <span className="font-medium">{pct(soma.provavelIncluia, soma.tinhaProvavel)}</span>
                  </>
                )}
                .
              </p>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
