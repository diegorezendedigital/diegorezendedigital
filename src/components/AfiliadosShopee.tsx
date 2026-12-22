"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { Sale, brl, mensagemErro } from "@/lib/types";
import { agruparPedidos, filtrarAfiliados, hojeBR, intervaloDoPeriodo, PERIODOS, resumir, vendaTT, type PeriodoId, type VendaTT } from "@/lib/afiliados-tiktok";
import type { AfiliadoAms, ProdutoAms } from "@/lib/server/ams-shopee";

// Afiliados da Shopee: comissão paga por pedido (do extrato do pedido) e, pela API de AMS, ranking de afiliados e produtos da campanha.
type Loja = { id: string; nome: string };
type Visao = "pedidos" | "afiliados" | "produtos";
type RespostaAms<T> = { itens: T[] | null; avisos: string[]; tecnico: string[] };
const VISOES: { id: Visao; nome: string }[] = [
  { id: "pedidos", nome: "Comissão por pedido" },
  { id: "afiliados", nome: "Ranking de afiliados" },
  { id: "produtos", nome: "Produtos nas campanhas" },
];
const PERIODOS_SIMPLES = PERIODOS.filter((p) => p.id !== "custom");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
const inteiro = (v: number | null) => (v == null ? "—" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(v));
const dinheiro = (v: number | null) => (v == null ? "—" : brl(v));

function Cartao({ rotulo, valor, tom = "" }: { rotulo: string; valor: string; tom?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2.5">
      <p className="text-[11px] text-slate-500">{rotulo}</p>
      <p className={`num truncate text-lg font-semibold ${tom || "text-slate-900"}`}>{valor}</p>
    </div>
  );
}

function Avisos({ lista }: { lista: string[] }) {
  return (
    <>
      {lista.map((a) => (
        <div key={a} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">{a}</div>
      ))}
    </>
  );
}

function Pedidos({ loja, periodo }: { loja: string; periodo: PeriodoId }) {
  const [vendas, setVendas] = useState<VendaTT[] | null>(null);
  const [erro, setErro] = useState("");
  const hoje = hojeBR();
  const { de, ate } = intervaloDoPeriodo(periodo, hoje, hoje, hoje);
  const seq = useRef(0);

  const carregar = useCallback(async () => {
    const n = ++seq.current;
    setErro("");
    try {
      const inicio = new Date(`${de}T00:00:00-03:00`).toISOString();
      const fim = new Date(`${ate}T23:59:59.999-03:00`).toISOString();
      const linhas: Sale[] = [];
      for (let i = 0; i < 20000; i += 1000) {
        const r = await supabase.from("sales").select("*").eq("marketplace_id", "shopee").gte("sold_at", inicio).lte("sold_at", fim).order("sold_at", { ascending: false }).order("id").range(i, i + 999);
        if (r.error) throw new Error(r.error.message);
        linhas.push(...((r.data ?? []) as Sale[]));
        if ((r.data ?? []).length < 1000) break;
      }
      if (n === seq.current) setVendas(linhas.map(vendaTT));
    } catch (e) {
      if (n === seq.current) {
        setErro(mensagemErro(e));
        setVendas([]);
      }
    }
  }, [de, ate]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const { pedidos, resumo } = useMemo(() => {
    const todas = vendas ?? [];
    const daLoja = loja ? todas.filter((v) => v.contaId === loja) : todas;
    const total = daLoja.reduce((t, v) => t + v.preco, 0);
    const ped = agruparPedidos(filtrarAfiliados(todas, loja, "todas"));
    return { pedidos: ped, resumo: resumir(ped, total) };
  }, [vendas, loja]);

  if (vendas === null) return <p className="text-sm text-slate-500">Carregando pedidos…</p>;
  return (
    <div className="space-y-3">
      {erro && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Cartao rotulo="Pedidos de afiliado" valor={inteiro(resumo.pedidos)} />
        <Cartao rotulo="Vendas" valor={brl(resumo.venda)} />
        <Cartao rotulo="Comissão paga" valor={brl(resumo.afiliado)} />
        <Cartao rotulo="Sobrou" valor={brl(resumo.sobra)} tom={resumo.sobra < 0 ? "text-red-600" : "text-emerald-700"} />
      </div>
      {resumo.pedidos > 0 && (
        <p className="text-xs text-slate-500">
          Comissão média de {resumo.pctComissao.toFixed(1).replace(".", ",")}% sobre a venda{resumo.pctDaLoja != null ? ` · afiliados somam ${resumo.pctDaLoja.toFixed(1).replace(".", ",")}% das vendas da loja` : ""}.
        </p>
      )}
      {pedidos.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white p-5 text-sm text-slate-600">
          Nenhum pedido com comissão de afiliado neste período. A comissão vem do extrato do pedido, que a Shopee libera depois que o pedido é concluído. Se você acabou de conectar a loja, atualize os pedidos em Pedidos.
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
          {pedidos.slice(0, 200).map((p) => (
            <li key={p.pedido} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="truncate text-slate-800">{p.itens[0].produto}{p.itens.length > 1 ? ` (+${p.itens.length - 1})` : ""}</p>
                <p className="text-xs text-slate-500">{dataHora(p.data)} · <span className="select-all font-mono">{p.pedido}</span></p>
              </div>
              <p className="num whitespace-nowrap text-right">
                {brl(p.preco)} <span className="text-slate-500">· comissão {brl(p.afiliado)}</span> · <span className={p.sobra < 0 ? "text-red-600" : "text-emerald-700"}>sobrou {brl(p.sobra)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ListaAms<T>({ loja, visao, dias, render, vazio }: { loja: string; visao: "afiliados" | "produtos"; dias: 7 | 30; render: (x: T) => JSX.Element; vazio: string }) {
  const [r, setR] = useState<RespostaAms<T> | null>(null);
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    let vivo = true;
    setR(null);
    setErro("");
    apiFetch<RespostaAms<T>>(`/api/afiliados/shopee?visao=${visao}&loja=${encodeURIComponent(loja)}&dias=${dias}`)
      .then((x) => vivo && setR(x))
      .catch((e) => vivo && setErro(mensagemErro(e)));
    return () => {
      vivo = false;
    };
  }, [loja, visao, dias]);

  if (erro) return <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>;
  if (!r) return <p className="text-sm text-slate-500">Lendo os dados de afiliados da Shopee…</p>;
  return (
    <div className="space-y-3">
      <Avisos lista={r.avisos} />
      {r.itens && r.itens.length > 0 && <ul className="divide-y divide-line rounded-2xl border border-line bg-white">{r.itens.map((x, i) => <li key={i} className="px-4 py-3 text-sm">{render(x)}</li>)}</ul>}
      {r.itens && r.itens.length === 0 && !r.avisos.length && <div className="rounded-2xl border border-line bg-white p-5 text-sm text-slate-600">{vazio}</div>}
      <button
        type="button"
        className="text-xs text-slate-500 underline underline-offset-4"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(["Afiliados Shopee (AMS)", ...r.tecnico, ...r.avisos.map((a) => `AVISO: ${a}`)].join("\n"));
            setCopiado(true);
            setTimeout(() => setCopiado(false), 2000);
          } catch {
            /* sem permissão para copiar */
          }
        }}
      >
        {copiado ? "Copiado" : "Copiar relatório técnico"}
      </button>
    </div>
  );
}

export default function AfiliadosShopee({ lojas }: { lojas: Loja[] }) {
  const [loja, setLoja] = useState("");
  const [visao, setVisao] = useState<Visao>("pedidos");
  const [periodo, setPeriodo] = useState<PeriodoId>("30d");
  const lojaAms = loja || lojas[0]?.id || "";
  const dias: 7 | 30 = periodo === "7d" || periodo === "hoje" || periodo === "ontem" ? 7 : 30;

  if (!lojas.length) {
    return (
      <div className="rounded-2xl border border-line bg-white p-6 text-sm text-slate-600">
        Nenhuma loja da Shopee conectada. Conecte em <a href="/dashboard/integracoes" className="font-semibold underline">Integrações</a>.
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {lojas.length > 1 && (
          <select value={loja} onChange={(e) => setLoja(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">{visao === "pedidos" ? "Todas as lojas" : lojas[0].nome}</option>
            {lojas.slice(visao === "pedidos" ? 0 : 1).map((l) => (
              <option key={l.id} value={l.id}>{l.nome}</option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {VISOES.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={visao === v.id} onClick={() => setVisao(v.id)} className={"rounded-lg border px-3 py-1.5 text-sm " + (visao === v.id ? "border-ink bg-ink text-white" : "border-slate-300 bg-white text-slate-700 hover:border-ink")}>
              {v.nome}
            </button>
          ))}
        </div>
        {visao !== "produtos" && (
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoId)} className="ml-auto rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" aria-label="Período">
            {PERIODOS_SIMPLES.filter((p) => visao === "pedidos" || p.id === "7d" || p.id === "30d").map((p) => (
              <option key={p.id} value={p.id}>{p.nome}</option>
            ))}
          </select>
        )}
      </div>

      {visao === "pedidos" && <Pedidos loja={loja} periodo={periodo} />}
      {visao === "afiliados" && (
        <ListaAms<AfiliadoAms>
          loja={lojaAms}
          visao="afiliados"
          dias={dias}
          vazio="A Shopee não informou afiliados com vendas neste período."
          render={(a) => (
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <p className="min-w-0 truncate font-medium text-slate-900">{a.nome}</p>
              <p className="num text-slate-700">
                {dinheiro(a.vendas)} em vendas · comissão {dinheiro(a.comissao)} · {inteiro(a.pedidos)} pedidos
              </p>
            </div>
          )}
        />
      )}
      {visao === "produtos" && (
        <ListaAms<ProdutoAms>
          loja={lojaAms}
          visao="produtos"
          dias={30}
          vazio="Nenhum produto da loja está na campanha aberta de afiliados."
          render={(p) => (
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <p className="min-w-0 flex-1 basis-60 truncate font-medium text-slate-900">{p.nome}</p>
              <p className="num text-slate-700">{p.comissaoPct != null ? `comissão ${p.comissaoPct.toFixed(1).replace(".", ",")}%` : "comissão —"}{p.status ? ` · ${p.status}` : ""}</p>
            </div>
          )}
        />
      )}
    </div>
  );
}
