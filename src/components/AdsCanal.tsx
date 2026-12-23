"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { acos, cpc, ctr, custoPorPedido, pctTxt, roas, type CanalAds, type MetricasAds, type ResumoCanal } from "@/lib/ads-canal";
import { dataCurta, inteiroTxt, moedaAds, PERIODOS_ADS, roasTxt, rotuloPeriodo, type PeriodoId } from "@/lib/ads-tiktok";

// Painel de ADS de um marketplace (Mercado Livre ou Shopee): gasto de hoje, do mês e do período, com métricas e gasto por dia.
type Conta = { id: string; nome: string };

const NOME_CANAL: Record<CanalAds, string> = { ml: "Mercado Livre", shopee: "Shopee" };

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white px-3 py-2.5">
      <p className="text-[11px] text-slate-500">{rotulo}</p>
      <p className="num truncate text-base font-semibold text-slate-900">{valor}</p>
    </div>
  );
}

function Destaque({ rotulo, sub, valor, extra }: { rotulo: string; sub: string; valor: string; extra?: string }) {
  return (
    <div className="rounded-2xl bg-gradient-to-b from-ink to-inkdeep p-4 text-white">
      <p className="text-sm text-[#B9DAE6]">{rotulo}</p>
      <p className="num mt-1 text-3xl font-semibold">{valor}</p>
      <p className="mt-1 text-xs text-[#8FC3D6]">{sub}{extra ? ` · ${extra}` : ""}</p>
    </div>
  );
}

function GastoPorDia({ resumo }: { resumo: ResumoCanal }) {
  const dias = resumo.diario.filter((d) => d.data >= resumo.mesDe);
  if (!dias.length) return null;
  const max = Math.max(...dias.map((d) => d.gasto), 1);
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-sm font-semibold text-slate-900">Gasto por dia no mês</p>
      <div className="mt-3 flex h-28 items-end gap-1" role="img" aria-label="Gasto por dia no mês">
        {dias.map((d) => (
          <div
            key={d.data}
            title={`${dataCurta(d.data)}: ${moedaAds(d.gasto)}`}
            className={"min-w-[4px] flex-1 rounded-t " + (d.data === resumo.hoje ? "bg-gold" : "bg-sky")}
            style={{ height: `${Math.max(3, (d.gasto / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
        <span>{dataCurta(dias[0].data)}</span>
        <span>{dataCurta(dias[dias.length - 1].data)}</span>
      </div>
    </div>
  );
}

export default function AdsCanal({ canal, contas }: { canal: CanalAds; contas: Conta[] }) {
  const [conta, setConta] = useState(contas[0]?.id ?? "");
  const [periodo, setPeriodo] = useState<PeriodoId>("hoje");
  const [resumo, setResumo] = useState<ResumoCanal | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const seq = useRef(0);

  const carregar = useCallback(async () => {
    if (canal === "shopee" && !conta) return;
    const n = ++seq.current;
    setCarregando(true);
    setErro("");
    try {
      const r = await apiFetch<ResumoCanal>(`/api/ads/resumo?canal=${canal}&conta=${encodeURIComponent(conta)}&periodo=${periodo}`);
      if (n === seq.current) setResumo(r);
    } catch (e) {
      if (n === seq.current) setErro(mensagemErro(e));
    } finally {
      if (n === seq.current) setCarregando(false);
    }
  }, [canal, conta, periodo]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function copiar() {
    if (!resumo) return;
    const txt = [`ADS ${NOME_CANAL[canal]} · conta ${resumo.conta.id} · ${resumo.geradoEm}`, ...resumo.tecnico, ...resumo.avisos.map((a) => `AVISO: ${a}`)].join("\n");
    try {
      await navigator.clipboard.writeText(txt);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para copiar */
    }
  }

  if (!contas.length) {
    return (
      <div className="rounded-2xl border border-line bg-white p-6 text-sm text-slate-600">
        Nenhuma conta do {NOME_CANAL[canal]} conectada. Conecte em <a href="/dashboard/integracoes" className="font-semibold underline">Integrações</a>.
      </div>
    );
  }

  const m = (x: MetricasAds | null, f: (v: MetricasAds) => string) => (x ? f(x) : "—");
  const gasto = (x: MetricasAds | null) => m(x, (v) => moedaAds(v.gasto));
  const p = resumo?.periodoTotais ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {contas.length > 1 && (
          <select value={conta} onChange={(e) => setConta(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            {contas.map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-1.5">
          {PERIODOS_ADS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setPeriodo(x.id)}
              className={"rounded-lg border px-3 py-1.5 text-sm " + (periodo === x.id ? "border-ink bg-ink text-white" : "border-slate-300 bg-white text-slate-700 hover:border-ink")}
            >
              {x.nome}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void carregar()} disabled={carregando} className="ml-auto rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:border-ink disabled:opacity-50">
          {carregando ? "Atualizando…" : "Atualizar"}
        </button>
      </div>

      {erro && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}

      {resumo && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Destaque rotulo="Gasto hoje" valor={gasto(resumo.dia)} sub={dataCurta(resumo.hoje)} extra={resumo.dia ? `${inteiroTxt(resumo.dia.cliques)} cliques` : undefined} />
            <Destaque rotulo="Gasto no mês" valor={gasto(resumo.mes)} sub={rotuloPeriodo(resumo.mesDe, resumo.hoje)} extra={resumo.mes ? `ROAS ${roasTxt(roas(resumo.mes))}` : undefined} />
            <Destaque rotulo="Saldo de anúncios" valor={resumo.conta.saldo != null ? moedaAds(resumo.conta.saldo, resumo.conta.moeda) : "—"} sub={resumo.conta.saldo != null ? resumo.conta.nome : `${NOME_CANAL[canal]} não informa saldo`} />
          </div>

          {resumo.partes && resumo.partes.length > 1 && (
            <div className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-slate-700">
              <p className="font-medium text-slate-900">De onde vem o gasto</p>
              <ul className="mt-1.5 space-y-1">
                {resumo.partes.map((x) => (
                  <li key={x.nome} className="flex flex-wrap justify-between gap-x-4">
                    <span>{x.nome}</span>
                    <span className="num text-slate-600">
                      hoje {x.dia == null ? "—" : moedaAds(x.dia)} · mês {x.mes == null ? "—" : moedaAds(x.mes)} · período {x.periodo == null ? "—" : moedaAds(x.periodo)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-slate-500">O gráfico por dia mostra só os anúncios CPC: a Shopee informa o GMV Max apenas em totais.</p>
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-900">Métricas de {rotuloPeriodo(resumo.periodo.de, resumo.periodo.ate)}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
              <Numero rotulo="Gasto" valor={gasto(p)} />
              <Numero rotulo="Vendas pelo anúncio" valor={m(p, (v) => (v.receita == null ? "—" : moedaAds(v.receita)))} />
              <Numero rotulo="ROAS" valor={m(p, (v) => roasTxt(roas(v)))} />
              <Numero rotulo="ACOS" valor={m(p, (v) => pctTxt(acos(v)))} />
              <Numero rotulo="Pedidos" valor={m(p, (v) => inteiroTxt(v.pedidos))} />
              <Numero rotulo="Custo por pedido" valor={m(p, (v) => { const c = custoPorPedido(v); return c == null ? "—" : moedaAds(c); })} />
              <Numero rotulo="Cliques" valor={m(p, (v) => inteiroTxt(v.cliques))} />
              <Numero rotulo="Impressões" valor={m(p, (v) => inteiroTxt(v.impressoes))} />
              <Numero rotulo="CTR" valor={m(p, (v) => pctTxt(ctr(v)))} />
              <Numero rotulo="CPC" valor={m(p, (v) => { const c = cpc(v); return c == null ? "—" : moedaAds(c); })} />
            </div>
          </div>

          <GastoPorDia resumo={resumo} />

          {resumo.campanhas.length > 0 && (
            <div className="rounded-2xl border border-line bg-white">
              <p className="border-b border-line px-4 py-3 text-sm font-semibold text-slate-900">Campanhas ({resumo.campanhas.length})</p>
              <ul className="divide-y divide-line">
                {resumo.campanhas.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{c.nome}</p>
                      <p className="text-xs text-slate-500">
                        {c.status === "active" ? "Ativa" : c.status === "paused" ? "Pausada" : c.status || "—"}
                        {c.orcamento != null ? ` · orçamento ${moedaAds(c.orcamento)}/dia` : ""}
                      </p>
                    </div>
                    <p className="num text-slate-700">
                      {moedaAds(c.metricas.gasto)} · {c.metricas.receita == null ? "—" : moedaAds(c.metricas.receita)} · ROAS {roasTxt(roas(c.metricas))}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="px-4 pb-3 text-[11px] text-slate-500">Cada campanha: gasto · vendas pelo anúncio · ROAS, no período escolhido.</p>
            </div>
          )}

          {resumo.avisos.map((a) => (
            <div key={a} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">{a}</div>
          ))}

          <button type="button" onClick={() => void copiar()} className="text-xs text-slate-500 underline underline-offset-4">
            {copiado ? "Copiado" : "Copiar relatório técnico"}
          </button>
        </>
      )}
      {!resumo && carregando && <p className="text-sm text-slate-500">Lendo os anúncios do {NOME_CANAL[canal]}…</p>}
    </div>
  );
}
