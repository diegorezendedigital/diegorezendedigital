"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import MarcaMP from "@/components/MarcaMP";
import { NOME_CANAL_ADS, type AcaoAds, type CanalConexao, type ConexaoAds, type EstadoAds } from "@/lib/ads-conexoes";

// Conexões de ADS: testa cada conta (Mercado Livre, Shopee e TikTok) e mostra o que falta para o sistema ler os anúncios.
type Resposta = { conexoes: ConexaoAds[]; geradoEm: string };

const MP: Record<CanalConexao, string> = { ml: "mercado_livre", shopee: "shopee", tiktok: "tiktok_shop" };

const COR: Record<EstadoAds, string> = {
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  sem_ads: "bg-amber-50 text-amber-900 ring-amber-200",
  sem_permissao: "bg-amber-50 text-amber-900 ring-amber-200",
  reconectar: "bg-amber-50 text-amber-900 ring-amber-200",
  nao_conectado: "bg-amber-50 text-amber-900 ring-amber-200",
  indisponivel: "bg-slate-100 text-slate-700 ring-slate-200",
  erro: "bg-red-50 text-red-800 ring-red-200",
};

const ROTULO_ACAO: Record<AcaoAds, string> = {
  reconectar_ml: "Reconectar",
  reautorizar_shopee: "Reautorizar loja",
  conectar_tiktok: "Conectar",
  abrir_integracoes: "Ir para Integrações",
};

const ROTA_ACAO: Partial<Record<AcaoAds, string>> = {
  reconectar_ml: "/api/ml/connect",
  reautorizar_shopee: "/api/shopee/connect",
  conectar_tiktok: "/api/tiktok/ads/connect",
};

export default function ConexoesAds() {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(false);
  const [indo, setIndo] = useState("");
  const [copiado, setCopiado] = useState(false);

  const testar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      const r = await apiFetch<Resposta>("/api/ads/conexoes");
      setDados(r);
      if (r.conexoes.some((c) => c.estado !== "ok")) setAberto(true);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void testar();
  }, [testar]);

  async function agir(c: ConexaoAds) {
    const rota = c.acao ? ROTA_ACAO[c.acao] : undefined;
    if (!rota) return;
    setIndo(`${c.canal}:${c.id}`);
    setErro("");
    try {
      const { url } = await apiFetch<{ url: string }>(rota, { method: "POST" });
      window.location.href = url;
    } catch (e) {
      setErro(mensagemErro(e));
      setIndo("");
    }
  }

  async function copiar() {
    if (!dados) return;
    const linhas = [`Conexões de ADS · ${dados.geradoEm}`];
    for (const c of dados.conexoes) {
      linhas.push(`[${NOME_CANAL_ADS[c.canal]}] ${c.nome}${c.id ? ` (${c.id})` : ""} · ${c.estado}`);
      for (const t of c.tecnico) linhas.push(`   ${t}`);
    }
    try {
      await navigator.clipboard.writeText(linhas.join("\n"));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para copiar */
    }
  }

  const lista = dados?.conexoes ?? [];
  const pendentes = lista.filter((c) => c.estado !== "ok");
  const conectadas = lista.length - pendentes.length;
  const resumo = !dados
    ? carregando
      ? "Testando as conexões de cada conta…"
      : "Não foi possível testar as conexões."
    : pendentes.length === 0
      ? `Tudo certo: ${conectadas === 1 ? "1 conta lendo os anúncios" : `${conectadas} contas lendo os anúncios`}.`
      : `${pendentes.length === 1 ? "1 conta precisa" : `${pendentes.length} contas precisam`} de atenção${conectadas ? ` · ${conectadas} conectada${conectadas === 1 ? "" : "s"}` : ""}.`;

  return (
    <section className="rounded-2xl border border-line bg-white" aria-labelledby="conexoes-ads">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="conexoes-ads" className="text-sm font-semibold text-slate-900">Conexões de ADS</h2>
          <p className={"text-sm " + (pendentes.length ? "text-amber-800" : "text-slate-600")}>{resumo}</p>
        </div>
        <button type="button" onClick={() => void testar()} disabled={carregando} className="btn-ghost">
          {carregando ? "Testando…" : "Testar de novo"}
        </button>
        {lista.length > 0 && (
          <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className="text-sm font-medium text-slate-700 underline underline-offset-4">
            {aberto ? "Esconder detalhes" : "Ver detalhes"}
          </button>
        )}
      </div>

      {erro && <p className="mx-4 mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}

      {aberto && lista.length > 0 && (
        <>
          <ul className="divide-y divide-line border-t border-line">
            {lista.map((c) => {
              const chave = `${c.canal}:${c.id}`;
              return (
                <li key={chave} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
                  <MarcaMP mp={MP[c.canal]} tamanho={22} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-slate-900">{c.nome}</p>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${COR[c.estado]}`}>{c.titulo}</span>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-600">{c.detalhe}</p>
                  </div>
                  {c.acao === "abrir_integracoes" ? (
                    <Link href="/dashboard/integracoes" className="btn-ghost shrink-0">
                      {ROTULO_ACAO[c.acao]}
                    </Link>
                  ) : c.acao ? (
                    <button type="button" className="btn shrink-0" disabled={indo === chave} onClick={() => void agir(c)}>
                      {indo === chave ? "Abrindo…" : ROTULO_ACAO[c.acao]}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="border-t border-line px-4 py-2.5">
            <button type="button" onClick={() => void copiar()} className="text-xs text-slate-500 underline underline-offset-4">
              {copiado ? "Copiado" : "Copiar relatório técnico"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
