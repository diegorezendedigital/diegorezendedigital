"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import { SQL_ADS_TIKTOK } from "@/lib/sql-ads-tiktok";
import {
  acaoDaCampanha,
  inteiroTxt,
  moedaAds,
  PERIODOS_ADS,
  roasTxt,
  rotuloPeriodo,
  rotuloStatus,
  type Campanha,
  type PeriodoId,
  type ResumoAds,
  type TomStatus,
} from "@/lib/ads-tiktok";

// ADS da TikTok (GMV Max): saldo da conta de anúncios, gasto de hoje e os números de cada campanha, com pausar/ativar.
// Os números vêm da API de Marketing da TikTok (app e autorização próprios, ver /api/tiktok/ads). Pensado para o celular em pé.
type ContaStatus = { advertiser_id: string; advertiser_name: string | null; moeda: string | null; fuso: string | null; connected_at: string; last_synced_at: string | null };
type Status = { configurado: boolean; redirectUri: string; precisaSQL: boolean; contas: ContaStatus[] };
type Aviso = { tom: "ok" | "erro" | "atencao"; texto: string };

const TOM_STATUS: Record<TomStatus, string> = {
  verde: "bg-emerald-50 text-emerald-700",
  cinza: "bg-slate-100 text-slate-600",
  ambar: "bg-amber-50 text-amber-700",
};
const TOM_CAIXA: Record<Aviso["tom"], string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  erro: "border-red-200 bg-red-50 text-red-700",
  atencao: "border-amber-200 bg-amber-50 text-amber-800",
};

const horaBR = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const dataHoraBR = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

function Caixa({ tom, children }: { tom: Aviso["tom"]; children: ReactNode }) {
  return <div className={`rounded-xl border px-3 py-2 text-sm ${TOM_CAIXA[tom]}`}>{children}</div>;
}

function Numero({ rotulo, valor, destaque = false }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-slate-500">{rotulo}</p>
      <p className={`num truncate font-semibold text-slate-900 ${destaque ? "text-xl" : "text-sm"}`}>{valor}</p>
    </div>
  );
}

function CartaoCampanha({ c, moeda, mostrarLoja, ocupado, onAcao }: { c: Campanha; moeda: string; mostrarLoja: boolean; ocupado: boolean; onAcao: (a: "pausar" | "ativar") => void }) {
  const st = rotuloStatus(c.status, c.situacao);
  const acao = acaoDaCampanha(c.status);
  const tipo = c.tipo === "live" ? "LIVE" : c.tipo === "produto" ? "Produto" : "";
  const sub = [tipo, mostrarLoja ? c.loja : ""].filter(Boolean).join(" · ");
  const extras = [
    c.receita != null ? `Receita ${moedaAds(c.receita, moeda)}` : "",
    c.custoPorPedido != null ? `Custo/pedido ${moedaAds(c.custoPorPedido, moeda)}` : "",
    c.orcamento != null ? `Orçamento ${moedaAds(c.orcamento, moeda)}` : "",
    c.roasMeta != null ? `Meta ROAS ${roasTxt(c.roasMeta)}` : "",
  ].filter(Boolean);
  return (
    <div className="card space-y-2 !p-3" data-campanha={c.id}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="line-clamp-2 break-words text-sm font-semibold text-slate-900" title={c.nome}>{c.nome}</p>
          {sub && <p className="truncate text-[11px] text-slate-500">{sub}</p>}
        </div>
        {st.texto !== "—" && <span className={`badge shrink-0 ${TOM_STATUS[st.tom]}`}>{st.texto}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Numero rotulo="Gasto" valor={moedaAds(c.gasto, moeda)} />
        <Numero rotulo="Pedidos" valor={inteiroTxt(c.pedidos)} />
        <Numero rotulo="ROAS" valor={roasTxt(c.roas)} />
      </div>
      {extras.length > 0 && <p className="text-[11px] leading-snug text-slate-500">{extras.join(" · ")}</p>}
      {acao && (
        <button type="button" className="btn-ghost !px-3 !py-1 text-xs" disabled={ocupado} onClick={() => onAcao(acao)}>
          {ocupado ? "Enviando…" : acao === "pausar" ? "Pausar" : "Ativar"}
        </button>
      )}
    </div>
  );
}

export default function AdsTikTokPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [conta, setConta] = useState("");
  const [periodo, setPeriodo] = useState<PeriodoId>("hoje");
  const [resumo, setResumo] = useState<ResumoAds | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroResumo, setErroResumo] = useState("");
  const [agindo, setAgindo] = useState("");
  const [copiou, setCopiou] = useState("");
  const [conectando, setConectando] = useState(false);
  const pedido = useRef(0);

  // Volta da TikTok depois da autorização: ?conectado=1 ou ?erro=...
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("conectado")) setAviso({ tom: "ok", texto: "Conta de anúncios conectada." });
      else if (q.get("erro") === "negado") setAviso({ tom: "atencao", texto: "A autorização foi cancelada. Toque em Conectar para tentar de novo." });
      else if (q.get("erro")) setAviso({ tom: "erro", texto: `Não consegui conectar${q.get("detalhe") ? `: ${q.get("detalhe")}` : "."}` });
      if (q.toString()) window.history.replaceState(null, "", window.location.pathname);
    } catch {
      /* sem endereço legível: segue normal */
    }
  }, []);

  const carregarStatus = useCallback(async () => {
    try {
      const s = await apiFetch<Status>("/api/tiktok/ads/status");
      setStatus(s);
      setConta((atual) => (s.contas.some((c) => c.advertiser_id === atual) ? atual : s.contas[0]?.advertiser_id ?? ""));
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  useEffect(() => {
    carregarStatus();
  }, [carregarStatus]);

  // Trocar de conta começa do zero
  useEffect(() => {
    setResumo(null);
  }, [conta]);

  const carregarResumo = useCallback(async () => {
    if (!conta) return;
    const n = ++pedido.current;
    setCarregando(true);
    setErroResumo("");
    try {
      const r = await apiFetch<ResumoAds>(`/api/tiktok/ads/resumo?advertiser_id=${encodeURIComponent(conta)}&periodo=${periodo}`);
      if (n === pedido.current) setResumo(r);
    } catch (e) {
      if (n === pedido.current) {
        setResumo(null);
        setErroResumo(mensagemErro(e));
      }
    } finally {
      if (n === pedido.current) setCarregando(false);
    }
  }, [conta, periodo]);
  useEffect(() => {
    carregarResumo();
  }, [carregarResumo]);

  async function conectar() {
    setConectando(true);
    setAviso(null);
    try {
      const r = await apiFetch<{ url: string }>("/api/tiktok/ads/connect", { method: "POST" });
      window.location.href = r.url;
    } catch (e) {
      setAviso({ tom: "erro", texto: mensagemErro(e) });
      setConectando(false);
    }
  }

  async function desconectar() {
    if (!conta || !window.confirm("Desconectar esta conta de anúncios do app? As campanhas na TikTok não mudam.")) return;
    try {
      await apiFetch("/api/tiktok/ads/disconnect", { method: "POST", body: JSON.stringify({ advertiser_id: conta }) });
      setResumo(null);
      await carregarStatus();
      setAviso({ tom: "ok", texto: "Conta desconectada." });
    } catch (e) {
      setAviso({ tom: "erro", texto: mensagemErro(e) });
    }
  }

  async function mudar(c: Campanha, acao: "pausar" | "ativar") {
    const pergunta = acao === "pausar" ? `Pausar a campanha “${c.nome}”? Ela para de gastar.` : `Ativar a campanha “${c.nome}”? Ela volta a gastar o orçamento.`;
    if (!window.confirm(pergunta)) return;
    setAgindo(c.id);
    setAviso(null);
    try {
      await apiFetch("/api/tiktok/ads/campanha", { method: "POST", body: JSON.stringify({ advertiser_id: conta, campaign_id: c.id, acao }) });
      setAviso({ tom: "ok", texto: acao === "pausar" ? "Campanha pausada." : "Campanha ativada." });
      await carregarResumo();
    } catch (e) {
      setAviso({ tom: "erro", texto: mensagemErro(e) });
    } finally {
      setAgindo("");
    }
  }

  async function copiar(chave: string, texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiou(chave);
      setTimeout(() => setCopiou((x) => (x === chave ? "" : x)), 2000);
    } catch {
      /* navegador sem permissão para copiar: o texto continua na tela */
    }
  }

  const contaAtual = status?.contas.find((c) => c.advertiser_id === conta);
  const moeda = resumo?.conta.moeda || contaAtual?.moeda || "BRL";
  const relatorio = resumo
    ? [
        `ADS TikTok · ${dataHoraBR(resumo.geradoEm)}`,
        `Período: ${resumo.periodo.id} (${resumo.periodo.de} a ${resumo.periodo.ate}) · hoje na conta: ${resumo.hoje}`,
        `Lojas: ${resumo.lojas.map((l) => `${l.nome} (${l.id})`).join(", ") || "nenhuma"}`,
        `Saldo: ${resumo.conta.saldo ?? "não informado"} ${resumo.conta.moeda}`,
        `Campanhas no período: ${resumo.campanhas.length}`,
        ...resumo.campanhas.slice(0, 30).map((c) => `  ${c.id} | ${c.nome} | ${c.status || "?"}/${c.situacao || "?"} | gasto ${c.gasto ?? "?"} | pedidos ${c.pedidos ?? "?"} | receita ${c.receita ?? "?"} | orçamento ${c.orcamento ?? "?"}`),
        ...resumo.avisos.map((a) => `AVISO: ${a}`),
        "",
        "Chamadas à TikTok:",
        ...resumo.tecnico,
      ].join("\n")
    : "";

  const hojeTot = resumo?.totaisHoje ?? null;
  const perTot = resumo?.totaisPeriodo ?? null;
  const estatisticas =
    periodo === "hoje"
      ? [
          { r: "Pedidos", v: inteiroTxt(perTot?.pedidos ?? null) },
          { r: "Receita", v: moedaAds(perTot?.receita ?? null, moeda) },
          { r: "ROAS", v: roasTxt(perTot?.roas) },
          { r: "Custo/pedido", v: moedaAds(perTot?.custoPorPedido ?? null, moeda) },
        ]
      : [
          { r: "Gasto", v: moedaAds(perTot?.gasto ?? null, moeda) },
          { r: "Pedidos", v: inteiroTxt(perTot?.pedidos ?? null) },
          { r: "Receita", v: moedaAds(perTot?.receita ?? null, moeda) },
          { r: "ROAS", v: roasTxt(perTot?.roas) },
        ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="page-title">ADS · TikTok</h1>
        <p className="mt-1 text-sm text-slate-600">Saldo, gasto e campanhas do GMV Max.</p>
      </div>

      {aviso && <Caixa tom={aviso.tom}>{aviso.texto}</Caixa>}
      {erro && <Caixa tom="erro">{erro}</Caixa>}
      {!status && !erro && <p className="text-sm text-slate-500">Carregando…</p>}

      {status?.precisaSQL && (
        <div className="card space-y-2 text-sm">
          <p className="font-semibold">Falta criar a tabela no Supabase (uma vez só)</p>
          <p className="text-slate-600">Copie o SQL, cole no SQL Editor do Supabase e toque em Run. Depois volte aqui.</p>
          <button type="button" className="btn-ghost" onClick={() => copiar("sql", SQL_ADS_TIKTOK)}>{copiou === "sql" ? "Copiado!" : "Copiar SQL"}</button>
        </div>
      )}

      {status && !status.configurado && (
        <div className="card space-y-3 text-sm">
          <p className="font-semibold">Ligar o ADS da TikTok</p>
          <p className="text-slate-600">A TikTok exige um app próprio para ler anúncios. É uma vez só:</p>
          <ol className="list-decimal space-y-1.5 pl-5 text-slate-700">
            <li>Em <b>business-api.tiktok.com/portal</b> → <b>My Apps</b> → crie o app (e-mail da empresa).</li>
            <li>Em “Redirect URL”, use o link abaixo. Permissões: Ad Account Management, Ads Management e Reporting.</li>
            <li>Quando a TikTok aprovar, coloque o <b>App ID</b> e o <b>Secret</b> na Vercel como <code className="rounded bg-slate-100 px-1 text-xs">TIKTOK_ADS_APP_ID</code> e <code className="rounded bg-slate-100 px-1 text-xs">TIKTOK_ADS_APP_SECRET</code> e publique de novo.</li>
            <li>Volte aqui e toque em Conectar.</li>
          </ol>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 select-all break-all rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700" aria-label="Redirect URL">{status.redirectUri}</p>
            <button type="button" className="btn-ghost shrink-0" onClick={() => copiar("url", status.redirectUri)}>{copiou === "url" ? "Copiado!" : "Copiar"}</button>
          </div>
          <p className="text-xs text-slate-500">A conta de anúncios (GMV Max), a conta TikTok e a loja precisam estar no mesmo Business Center.</p>
        </div>
      )}

      {status && status.configurado && !status.precisaSQL && status.contas.length === 0 && (
        <div className="card space-y-3 text-sm">
          <p className="font-semibold">Conectar a conta de anúncios</p>
          <p className="text-slate-600">Você autoriza na TikTok e volta para cá. O app só lê saldo e campanhas, e pausa ou ativa quando você tocar no botão.</p>
          <button type="button" className="btn" disabled={conectando} onClick={conectar}>{conectando ? "Abrindo a TikTok…" : "Conectar TikTok Ads"}</button>
        </div>
      )}

      {status && status.contas.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            {status.contas.length > 1 ? (
              <select className="input min-w-0 flex-1" value={conta} onChange={(e) => setConta(e.target.value)} aria-label="Conta de anúncios">
                {status.contas.map((c) => (
                  <option key={c.advertiser_id} value={c.advertiser_id}>{c.advertiser_name || c.advertiser_id}</option>
                ))}
              </select>
            ) : (
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">{resumo?.conta.nome || contaAtual?.advertiser_name || conta}</p>
            )}
            <button type="button" className="btn-ghost shrink-0" onClick={carregarResumo} disabled={carregando}>{carregando ? "Lendo…" : "Atualizar"}</button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Período">
            {PERIODOS_ADS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={periodo === p.id}
                onClick={() => setPeriodo(p.id)}
                className={`rounded-full px-2.5 py-1.5 text-sm font-medium ${periodo === p.id ? "bg-brand text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}
              >
                {p.nome}
              </button>
            ))}
          </div>

          {erroResumo && <Caixa tom="erro">{erroResumo}</Caixa>}
          {resumo?.avisos.map((a) => (
            <Caixa key={a} tom="atencao">{a}</Caixa>
          ))}
          {!resumo && carregando && <p className="text-sm text-slate-500">Lendo a TikTok…</p>}

          {resumo && (
            <div className={`space-y-3 ${carregando ? "opacity-60" : ""}`}>
              <div className="grid grid-cols-2 gap-3">
                <div className="card !p-3">
                  <Numero rotulo="Saldo atual" valor={moedaAds(resumo.conta.saldo, moeda)} destaque />
                  {resumo.conta.saldo == null && <p className="mt-0.5 truncate text-[11px] text-slate-500">não informado</p>}
                </div>
                <div className="card !p-3">
                  <Numero rotulo="Gasto de hoje" valor={hojeTot ? moedaAds(hojeTot.gasto, moeda) : "—"} destaque />
                  {periodo !== "hoje" && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{hojeTot ? `${inteiroTxt(hojeTot.pedidos)} pedidos · ROAS ${roasTxt(hojeTot.roas)}` : "sem relatório"}</p>
                  )}
                </div>
              </div>

              {perTot && (
                <div className="card !p-3">
                  <p className="mb-1.5 text-xs font-medium text-slate-500">
                    {PERIODOS_ADS.find((p) => p.id === periodo)?.nome} · {rotuloPeriodo(resumo.periodo.de, resumo.periodo.ate)}
                  </p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                    {estatisticas.map((x) => (
                      <Numero key={x.r} rotulo={x.r} valor={x.v} />
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  Campanhas <span className="font-normal text-slate-400">{resumo.campanhas.length}</span>
                </p>
                {resumo.campanhas.length === 0 ? (
                  <div className="card text-sm text-slate-600">Nenhuma campanha do GMV Max encontrada neste período.</div>
                ) : (
                  <div className="grid gap-2 lg:grid-cols-2">
                    {resumo.campanhas.map((c) => (
                      <CartaoCampanha key={c.id} c={c} moeda={moeda} mostrarLoja={resumo.lojas.length > 1} ocupado={agindo === c.id} onAcao={(a) => mudar(c, a)} />
                    ))}
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-400">Atualizado às {horaBR(resumo.geradoEm)} · dados da TikTok no fuso da conta ({resumo.conta.fuso || "Brasília"}).</p>
            </div>
          )}

          <details className="card !p-3 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">Relatório técnico e conexão</summary>
            <div className="mt-3 space-y-3">
              {resumo ? (
                <>
                  <p className="text-xs text-slate-500">Se algum número não bater com o da TikTok, toque em Copiar relatório e cole na conversa.</p>
                  <button type="button" className="btn-ghost" onClick={() => copiar("relatorio", relatorio)}>{copiou === "relatorio" ? "Copiado!" : "Copiar relatório"}</button>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 font-mono text-[11px] leading-snug text-slate-700">{resumo.tecnico.join("\n")}</pre>
                </>
              ) : (
                <p className="text-xs text-slate-500">O relatório aparece depois da primeira leitura.</p>
              )}
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <button type="button" className="btn-ghost" disabled={conectando} onClick={conectar}>{conectando ? "Abrindo a TikTok…" : "Conectar de novo"}</button>
                <button type="button" className="btn-ghost text-red-600" onClick={desconectar}>Desconectar esta conta</button>
              </div>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
