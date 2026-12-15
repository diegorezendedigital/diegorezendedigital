"use client";

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { sincronizarVendas } from "@/lib/sincronizar";
import MarcaMP from "@/components/MarcaMP";
import { PainelCriadores, ReprocessarSemArroba, useIdentificarCriadores } from "@/components/IdentificarCriadores";
import { diasDeAfiliado, lerCriador, pendentesDeCriador, rotuloCriador } from "@/lib/criador";
import { Sale, brl, mensagemErro, pct } from "@/lib/types";
import {
  NOME_ORDEM,
  NOME_ORIGEM,
  ORIGENS,
  PERIODOS,
  agruparPedidos,
  ehAmostra,
  filtrarAfiliados,
  hojeBR,
  intervaloDoPeriodo,
  rankingCriadores,
  rankingProdutos,
  resumir,
  resumirAmostras,
  vendaTT,
  type ChaveOrdem,
  type FiltroOrigem,
  type PedidoAfil,
  type PeriodoId,
  type VendaTT,
} from "@/lib/afiliados-tiktok";

type Visao = "criadores" | "pedidos" | "produtos";
const VISOES: { id: Visao; nome: string }[] = [
  { id: "criadores", nome: "Criadores" },
  { id: "pedidos", nome: "Pedidos" },
  { id: "produtos", nome: "Produtos" },
];

const guardar = (chave: string, valor: string) => {
  try {
    localStorage.setItem(`afiliados.${chave}`, valor);
  } catch {
    /* navegador sem armazenamento */
  }
};

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
const corSobra = (v: number) => (v < -0.004 ? "text-red-600" : "text-emerald-700");
const tituloPedido = (p: PedidoAfil) => `${p.itens[0].produto}${p.itens.length > 1 ? ` (+${p.itens.length - 1})` : ""}`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const ESTILO_ORIGEM: Record<string, string> = {
  live: "bg-rose-50 text-rose-700",
  video: "bg-sky-50 text-sky-700",
  vitrine: "bg-emerald-50 text-emerald-700",
  anuncio: "bg-amber-50 text-amber-700",
  afiliado: "bg-slate-100 text-slate-600",
  amostra: "bg-violet-50 text-violet-700",
};

function Origem({ o }: { o: string }) {
  return <span className={`badge ${ESTILO_ORIGEM[o] ?? "bg-slate-100 text-slate-600"}`}>{NOME_ORIGEM[o] ?? o}</span>;
}

// @ do criador: certo em texto normal; provável em âmbar, com os outros candidatos no balão
function Arroba({ bruto }: { bruto: string }) {
  const c = lerCriador(bruto);
  if (!c) return <span className="text-slate-400">sem @</span>;
  if (!c.provavel) return <span className="font-medium">@{c.principal}</span>;
  return (
    <span className="font-medium text-amber-700" title={rotuloCriador(bruto)}>
      @{c.principal}
      {c.candidatos.length > 1 ? ` +${c.candidatos.length - 1}` : ""} <span className="text-[11px] font-normal">(provável)</span>
    </span>
  );
}

function Cartao({ titulo, valor, sub, tom = "text-slate-900" }: { titulo: string; valor: string; sub?: ReactNode; tom?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-white p-3 shadow-card sm:p-4">
      <p className="truncate text-xs font-medium text-slate-500">{titulo}</p>
      <p className={`mt-0.5 truncate font-display text-xl font-semibold sm:text-2xl ${tom}`}>{valor}</p>
      {sub != null && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

// Pedidos de um criador (ou de um grupo), em linhas curtas, com o número do pedido (um toque seleciona tudo, para copiar)
function PedidosMini({ pedidos, largo = false }: { pedidos: PedidoAfil[]; largo?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100 text-xs">
      {pedidos.map((p) => {
        const valores = (
          <>
            {brl(p.preco)} <span className="text-slate-500">· comissão {brl(p.afiliado)}</span> · <span className={corSobra(p.sobra)}>sobrou {brl(p.sobra)}</span>
          </>
        );
        return largo ? (
          <li key={p.pedido} className="grid grid-cols-[6rem_9.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5">
            <span className="text-slate-500">{dataHora(p.data)}</span>
            <span className="select-all font-mono text-[11px] text-slate-500">{p.pedido}</span>
            <span className="truncate text-slate-700" title={p.itens.map((x) => `${x.produto}${x.sku ? ` (${x.sku})` : ""}`).join(" + ")}>
              {tituloPedido(p)}
            </span>
            <span className="whitespace-nowrap text-right">{valores}</span>
          </li>
        ) : (
          <li key={p.pedido} className="py-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="min-w-0 flex-1 basis-48 truncate text-slate-700">
                <span className="text-slate-500">{dataHora(p.data)}</span> · {tituloPedido(p)}
              </span>
              <span className="shrink-0 whitespace-nowrap text-right">{valores}</span>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-slate-400">
              #<span className="select-all">{p.pedido}</span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}

const textoOrigens = (o: Record<string, number>) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${NOME_ORIGEM[k] ?? k} ${n}`)
    .join(" · ");

export default function AfiliadosTikTokPage() {
  const hoje = hojeBR();
  const [lojas, setLojas] = useState<{ id: string; nome: string }[] | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoId>("30d");
  const [de, setDe] = useState(hoje);
  const [ate, setAte] = useState(hoje);
  const [lojaSel, setLojaSel] = useState("");
  const [origem, setOrigem] = useState<FiltroOrigem>("todas");
  const [visao, setVisao] = useState<Visao>("criadores");
  const [ordem, setOrdem] = useState<ChaveOrdem>("venda");
  const [vendas, setVendas] = useState<VendaTT[] | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [atualizando, setAtualizando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [limite, setLimite] = useState(100);

  // Escolhas salvas neste navegador
  useEffect(() => {
    try {
      const p = localStorage.getItem("afiliados.periodo");
      if (p && p !== "custom" && PERIODOS.some((x) => x.id === p)) setPeriodo(p as PeriodoId);
      const o = localStorage.getItem("afiliados.origem");
      if (o && ORIGENS.some((x) => x.id === o)) setOrigem(o as FiltroOrigem);
      const v = localStorage.getItem("afiliados.visao");
      if (v === "criadores" || v === "pedidos" || v === "produtos") setVisao(v);
      setLojaSel(localStorage.getItem("afiliados.loja") || "");
    } catch {
      /* navegador sem armazenamento */
    }
  }, []);

  useEffect(() => {
    apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/tiktok/accounts")
      .then((r) => setLojas((r.accounts ?? []).map((c) => ({ id: String(c.shop_id), nome: c.store_name || c.shop_name || String(c.shop_id) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))))
      .catch(() => setLojas([]));
  }, []);
  const nomeLoja = useCallback((id: string) => lojas?.find((x) => x.id === id)?.nome ?? "", [lojas]);
  // Uma loja salva que não existe mais volta para "todas"
  const lojaEfetiva = lojas?.some((l) => l.id === lojaSel) ? lojaSel : "";

  const { de: deP, ate: ateP } = intervaloDoPeriodo(periodo, hoje, de, ate);
  const ultimaCarga = useRef(0);
  const carregar = useCallback(async () => {
    const meu = ++ultimaCarga.current;
    setErro("");
    try {
      if (deP > ateP) {
        setErro("A data inicial é depois da final.");
        setVendas([]);
        return;
      }
      const inicio = new Date(`${deP}T00:00:00-03:00`).toISOString();
      const fim = new Date(`${ateP}T23:59:59.999-03:00`).toISOString();
      // O banco devolve no máximo 1000 linhas por consulta: busca em blocos.
      const linhas: Sale[] = [];
      for (let i = 0; i < 20000; i += 1000) {
        const r = await supabase.from("sales").select("*").eq("marketplace_id", "tiktok_shop").gte("sold_at", inicio).lte("sold_at", fim).order("sold_at", { ascending: false }).order("id").range(i, i + 999);
        if (r.error) throw new Error(r.error.message);
        linhas.push(...((r.data ?? []) as Sale[]));
        if ((r.data ?? []).length < 1000) break;
      }
      if (meu === ultimaCarga.current) setVendas(linhas.map(vendaTT));
    } catch (e) {
      if (meu === ultimaCarga.current) {
        setErro(mensagemErro(e));
        setVendas([]);
      }
    }
  }, [deP, ateP]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;

  // Busca os pedidos novos da TikTok (só as lojas da TikTok) e recarrega a tela
  const ocupado = useRef(false);
  const atualizar = useCallback(
    async (dias: number, silencioso: boolean) => {
      if (ocupado.current || !lojas || lojas.length === 0) return;
      ocupado.current = true;
      setAtualizando(true);
      setAviso("");
      if (!silencioso) setErro("");
      try {
        const r = await sincronizarVendas(dias, (t) => setProgresso(t), lojas.map((l) => l.id));
        if (r.avisos.length && !silencioso) setAviso(r.avisos.join(" "));
        await carregarRef.current();
      } catch (e) {
        if (!silencioso) setErro(mensagemErro(e));
      } finally {
        ocupado.current = false;
        setAtualizando(false);
        setProgresso("");
      }
    },
    [lojas]
  );
  // Ao abrir, busca em silêncio os últimos 2 dias
  const jaAtualizou = useRef(false);
  useEffect(() => {
    if (jaAtualizou.current || !lojas || lojas.length === 0) return;
    jaAtualizou.current = true;
    void atualizar(2, true);
  }, [lojas, atualizar]);

  const vendasLoja = useMemo(() => (vendas ?? []).filter((v) => !lojaEfetiva || v.contaId === lojaEfetiva), [vendas, lojaEfetiva]);
  const afiliadasLoja = useMemo(() => filtrarAfiliados(vendas ?? [], lojaEfetiva, "todas"), [vendas, lojaEfetiva]);
  const filtradas = useMemo(() => filtrarAfiliados(vendas ?? [], lojaEfetiva, origem), [vendas, lojaEfetiva, origem]);
  const pedidos = useMemo(() => agruparPedidos(filtradas), [filtradas]);
  const vendaTotalLoja = useMemo(() => vendasLoja.filter((v) => !ehAmostra(v)).reduce((t, v) => t + v.preco, 0), [vendasLoja]);
  const resumo = useMemo(() => resumir(pedidos, vendaTotalLoja), [pedidos, vendaTotalLoja]);
  const amostras = useMemo(() => resumirAmostras(vendasLoja.filter(ehAmostra)), [vendasLoja]);
  const criadores = useMemo(() => rankingCriadores(pedidos, ordem), [pedidos, ordem]);
  const produtos = useMemo(() => rankingProdutos(filtradas, ordem), [filtradas, ordem]);
  const pendentes = useMemo(() => pendentesDeCriador(afiliadasLoja), [afiliadasLoja]);
  const todosDias = useMemo(() => diasDeAfiliado(afiliadasLoja), [afiliadasLoja]);
  // Controlador dos botões de criador: o painel de cima e o botão do card "Sem @ identificado" mostram o mesmo andamento
  const ctl = useIdentificarCriadores({
    pendentes,
    todos: todosDias,
    lojas: lojaEfetiva ? [lojaEfetiva] : (lojas ?? []).map((l) => l.id),
    nomeLoja,
    aoTerminar: () => carregarRef.current(),
  });
  const mostrarLoja = (lojas?.length ?? 0) > 1 && !lojaEfetiva;

  const alternar = (chave: string) =>
    setAbertos((a) => {
      const n = new Set(a);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });
  const teclaAbrir = (chave: string) => (e: { key: string; preventDefault: () => void }) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      alternar(chave);
    }
  };

  if (lojas && lojas.length === 0)
    return (
      <div className="space-y-4">
        <h1 className="page-title">Afiliados TikTok</h1>
        <div className="card text-sm text-slate-600">
          Nenhuma loja da TikTok Shop conectada. Conecte em <Link href="/dashboard/integracoes" className="font-medium text-brand underline">Integrações</Link> para ver as vendas dos criadores aqui.
        </div>
      </div>
    );

  const carregando = vendas === null || lojas === null;
  // Datas do período no rótulo (sem o ano quando é o ano de hoje)
  const curta = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}${iso.slice(0, 4) === hoje.slice(0, 4) ? "" : `/${iso.slice(2, 4)}`}`;
  const faixaTexto = deP === ateP ? curta(deP) : `${curta(deP)} a ${curta(ateP)}`;
  const semOrdem = visao === "pedidos";

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h1 className="page-title flex items-center gap-2">
            <MarcaMP mp="tiktok_shop" tamanho={28} />
            Afiliados TikTok
          </h1>
          <button type="button" className="btn-ghost shrink-0" title="Busca os pedidos novos da TikTok Shop" disabled={atualizando || carregando} onClick={() => void atualizar(3, false)}>
            {atualizando ? "Atualizando…" : "Atualizar"}
          </button>
        </div>
        <p className="text-sm text-slate-600">Quem vendeu pela TikTok Shop como afiliado, quanto custou e quanto sobrou.</p>
        {progresso && <p className="truncate font-mono text-[11px] text-slate-500">{progresso}</p>}
      </div>

      <div className="card grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <div>
          <label className="label">
            Período <span className="font-normal text-slate-400">· {faixaTexto}</span>
          </label>
          <select
            className="input"
            value={periodo}
            onChange={(e) => {
              const v = e.target.value as PeriodoId;
              setPeriodo(v);
              setLimite(100);
              if (v !== "custom") guardar("periodo", v);
            }}
          >
            {PERIODOS.map((p) => (
              <option key={p.id} value={p.id}>{p.nome}</option>
            ))}
          </select>
        </div>
        {lojas && lojas.length > 1 && (
          <div>
            <label className="label">Loja</label>
            <select
              className="input"
              value={lojaEfetiva}
              onChange={(e) => {
                setLojaSel(e.target.value);
                setLimite(100);
                guardar("loja", e.target.value);
              }}
            >
              <option value="">Todas as lojas</option>
              {lojas.map((l) => (
                <option key={l.id} value={l.id}>{l.nome}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label">Origem da venda</label>
          <select
            className={`input ${origem !== "todas" ? "!border-brand !text-brand" : ""}`}
            value={origem}
            onChange={(e) => {
              setOrigem(e.target.value as FiltroOrigem);
              setLimite(100);
              guardar("origem", e.target.value);
            }}
          >
            {ORIGENS.map((o) => (
              <option key={o.id} value={o.id}>{o.nome}</option>
            ))}
          </select>
        </div>
        {periodo === "custom" && (
          <>
            <div>
              <label className="label">De</label>
              <input type="date" className="input" value={de} max={ate} onChange={(e) => setDe(e.target.value)} />
            </div>
            <div>
              <label className="label">Até</label>
              <input type="date" className="input" value={ate} min={de} max={hoje} onChange={(e) => setAte(e.target.value)} />
            </div>
          </>
        )}
      </div>

      {erro && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {aviso && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{aviso}</div>}

      {carregando ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
            <Cartao titulo="Vendas de afiliados" valor={brl(resumo.venda)} sub={`${plural(resumo.pedidos, "pedido", "pedidos")}${resumo.pctDaLoja != null ? ` · ${pct(resumo.pctDaLoja)} da loja` : ""}`} />
            <Cartao titulo="Comissão dos criadores" valor={brl(resumo.afiliado)} sub={`${pct(resumo.pctComissao)} da venda`} />
            <Cartao
              titulo="Sobrou"
              valor={brl(resumo.sobra)}
              tom={corSobra(resumo.sobra)}
              sub={
                <>
                  {pct(resumo.margem)} de margem
                  {resumo.negativos > 0 && <span className="text-red-600"> · {plural(resumo.negativos, "pedido", "pedidos")} no prejuízo</span>}
                </>
              }
            />
            <Cartao
              titulo="Criadores"
              valor={String(resumo.criadores)}
              sub={
                resumo.semCriador > 0 ? <span className="text-amber-700">{plural(resumo.semCriador, "pedido sem @", "pedidos sem @")}</span> : "todos identificados"
              }
            />
            {amostras.pedidos > 0 && <Cartao titulo="Amostras enviadas" valor={plural(amostras.unidades, "peça", "peças")} sub={`custo ${brl(amostras.custo)} · ${plural(amostras.pedidos, "pedido", "pedidos")}`} tom={amostras.custo > 0 ? "text-violet-700" : "text-slate-900"} />}
          </div>

          <PainelCriadores controle={ctl} />

          {pedidos.length === 0 ? (
            <div className="card text-sm text-slate-600">
              Nenhuma venda de afiliado neste período. Escolha outro período ou use “Atualizar”.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex w-fit gap-1 rounded-full bg-white p-1 shadow-soft">
                  {VISOES.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${visao === v.id ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-100"}`}
                      onClick={() => {
                        setVisao(v.id);
                        guardar("visao", v.id);
                      }}
                    >
                      {v.nome}
                    </button>
                  ))}
                </div>
                {!semOrdem && (
                  <label className="flex items-center gap-2 text-xs text-slate-500">
                    Ordenar por
                    <select className="input !w-auto !py-1.5" value={ordem} onChange={(e) => setOrdem(e.target.value as ChaveOrdem)}>
                      {(Object.keys(NOME_ORDEM) as ChaveOrdem[]).map((k) => (
                        <option key={k} value={k}>{NOME_ORDEM[k]}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {visao === "criadores" && (
                <>
                  <div className="space-y-2 md:hidden">
                    {criadores.map((c, i) => {
                      const chave = `c:${c.chave}`;
                      const aberto = abertos.has(chave);
                      return (
                        <div key={chave} className="rounded-2xl bg-white p-3 shadow-card">
                          <button type="button" className="flex w-full items-start gap-3 text-left" aria-expanded={aberto} onClick={() => alternar(chave)}>
                            <span className="w-5 shrink-0 pt-0.5 text-xs text-slate-400">{c.semArroba ? "" : i + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate font-semibold ${c.semArroba ? "text-slate-500" : ""}`}>{c.nome}</span>
                              <span className="block text-xs text-slate-500">
                                {plural(c.pedidos.length, "pedido", "pedidos")} · comissão {brl(c.afiliado)}
                                {c.provaveis > 0 && <span className="text-amber-700"> · {c.provaveis} com palpite</span>}
                              </span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block font-semibold">{brl(c.venda)}</span>
                              <span className={`block text-xs ${corSobra(c.sobra)}`}>sobrou {brl(c.sobra)} · {pct(c.margem)}</span>
                            </span>
                          </button>
                          {c.semArroba && <ReprocessarSemArroba controle={ctl} className="mt-2 border-t border-slate-100 pt-2" />}
                          {aberto && (
                            <div className="mt-2 border-t border-slate-100 pt-1">
                              <PedidosMini pedidos={c.pedidos} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="hidden overflow-x-auto rounded-3xl bg-white p-2 shadow-card md:block">
                    <table className="w-full" data-no-stack="">
                      <thead>
                        <tr>
                          <th className="th w-8">#</th>
                          <th className="th">Criador</th>
                          <th className="th text-right">Pedidos</th>
                          <th className="th text-right">Vendas</th>
                          <th className="th text-right">Comissão</th>
                          <th className="th text-right">Sobrou</th>
                          <th className="th text-right">Margem</th>
                          <th className="th">Origem</th>
                          <th className="th w-6" />
                        </tr>
                      </thead>
                      <tbody>
                        {criadores.map((c, i) => {
                          const chave = `c:${c.chave}`;
                          const aberto = abertos.has(chave);
                          return (
                            <Fragment key={chave}>
                              <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" tabIndex={0} aria-expanded={aberto} onClick={() => alternar(chave)} onKeyDown={teclaAbrir(chave)}>
                                <td className="td text-slate-400">{c.semArroba ? "" : i + 1}</td>
                                <td className={`td font-medium ${c.semArroba ? "text-slate-500" : ""}`}>
                                  {c.nome}
                                  {c.provaveis > 0 && <span className="ml-1.5 text-[11px] font-normal text-amber-700">({c.provaveis} com palpite)</span>}
                                  {c.semArroba && (
                                    <span className="ml-3 inline-block align-middle">
                                      <ReprocessarSemArroba controle={ctl} linha />
                                    </span>
                                  )}
                                </td>
                                <td className="td text-right">{c.pedidos.length}</td>
                                <td className="td text-right">{brl(c.venda)}</td>
                                <td className="td text-right">{brl(c.afiliado)}</td>
                                <td className={`td text-right ${corSobra(c.sobra)}`}>{brl(c.sobra)}</td>
                                <td className="td text-right">{pct(c.margem)}</td>
                                <td className="td text-xs text-slate-500">{textoOrigens(c.origens)}</td>
                                <td className="td text-slate-400">{aberto ? "▲" : "▼"}</td>
                              </tr>
                              {aberto && (
                                <tr className="bg-slate-50">
                                  <td className="px-4 pb-3 pt-1" colSpan={9}>
                                    <PedidosMini pedidos={c.pedidos} largo />
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 font-semibold">
                          <td className="td" />
                          <td className="td">Total</td>
                          <td className="td text-right">{resumo.pedidos}</td>
                          <td className="td text-right">{brl(resumo.venda)}</td>
                          <td className="td text-right">{brl(resumo.afiliado)}</td>
                          <td className={`td text-right ${corSobra(resumo.sobra)}`}>{brl(resumo.sobra)}</td>
                          <td className="td text-right">{pct(resumo.margem)}</td>
                          <td className="td" />
                          <td className="td" />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}

              {visao === "pedidos" && (
                <>
                  <div className="space-y-2 md:hidden">
                    {pedidos.slice(0, limite).map((p) => (
                      <div key={p.pedido} className="rounded-2xl bg-white p-3 shadow-card">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span className="min-w-0 truncate">
                            {dataHora(p.data)}
                            {mostrarLoja && nomeLoja(p.contaId) ? ` · ${nomeLoja(p.contaId)}` : ""}
                          </span>
                          <Origem o={p.origem} />
                        </div>
                        <p className="mt-1 truncate text-sm font-medium">{tituloPedido(p)}</p>
                        <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate"><Arroba bruto={p.criador} /></span>
                          <span className="shrink-0 font-semibold">{brl(p.preco)}</span>
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-2 text-xs text-slate-500">
                          <span>comissão {brl(p.afiliado)}{p.preco > 0 ? ` (${pct((p.afiliado / p.preco) * 100)})` : ""}</span>
                          <span className={corSobra(p.sobra)}>sobrou {brl(p.sobra)} · {pct(p.margem)}</span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                          #<span className="select-all">{p.pedido}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="hidden overflow-x-auto rounded-3xl bg-white p-2 shadow-card md:block">
                    <table className="w-full" data-no-stack="">
                      <thead>
                        <tr>
                          <th className="th">Data</th>
                          <th className="th">Pedido</th>
                          {mostrarLoja && <th className="th">Loja</th>}
                          <th className="th">Produto</th>
                          <th className="th">Criador</th>
                          <th className="th">Origem</th>
                          <th className="th text-right">Venda</th>
                          <th className="th text-right">Comissão</th>
                          <th className="th text-right">Sobrou</th>
                          <th className="th text-right">Margem</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pedidos.slice(0, limite).map((p) => (
                          <tr key={p.pedido} className="border-t border-slate-100">
                            <td className="td text-slate-600">{dataHora(p.data)}</td>
                            <td className="td whitespace-nowrap font-mono text-xs text-slate-500">
                              <span className="select-all">{p.pedido}</span>
                            </td>
                            {mostrarLoja && <td className="td text-slate-600">{nomeLoja(p.contaId)}</td>}
                            <td className="td max-w-[220px] truncate" title={p.itens.map((x) => `${x.produto}${x.sku ? ` (${x.sku})` : ""}`).join(" + ")}>
                              {tituloPedido(p)}
                              {p.itens[0].sku && <span className="ml-1.5 text-[11px] text-slate-400">{p.itens[0].sku}</span>}
                            </td>
                            <td className="td"><Arroba bruto={p.criador} /></td>
                            <td className="td"><Origem o={p.origem} /></td>
                            <td className="td text-right">{brl(p.preco)}</td>
                            <td className="td text-right">
                              {brl(p.afiliado)}
                              {p.preco > 0 && <span className="ml-1 text-[11px] text-slate-400">{pct((p.afiliado / p.preco) * 100)}</span>}
                            </td>
                            <td className={`td text-right ${corSobra(p.sobra)}`}>{brl(p.sobra)}</td>
                            <td className="td text-right">{pct(p.margem)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {pedidos.length > limite && (
                    <div className="text-center">
                      <button type="button" className="btn-ghost" onClick={() => setLimite((l) => l + 100)}>
                        Mostrar mais ({pedidos.length - limite} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}

              {visao === "produtos" && (
                <>
                  <div className="space-y-2 md:hidden">
                    {produtos.map((p, i) => {
                      const chave = `p:${p.chave}`;
                      const aberto = abertos.has(chave);
                      return (
                        <div key={chave} className="rounded-2xl bg-white p-3 shadow-card">
                          <button type="button" className="flex w-full items-start gap-3 text-left" aria-expanded={aberto} onClick={() => alternar(chave)}>
                            <span className="w-5 shrink-0 pt-0.5 text-xs text-slate-400">{i + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 text-sm font-semibold">{p.produto}</span>
                              <span className="block truncate text-xs text-slate-500">{p.sku ? `${p.sku} · ` : ""}{plural(p.qtd, "peça", "peças")}</span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block font-semibold">{brl(p.venda)}</span>
                              <span className={`block text-xs ${corSobra(p.sobra)}`}>sobrou {brl(p.sobra)} · {pct(p.margem)}</span>
                            </span>
                          </button>
                          {aberto && (
                            <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                              {p.criadores.map((c) => (
                                <li key={c.nome} className="flex items-baseline justify-between gap-3 py-1.5">
                                  <span className={`truncate ${c.semArroba ? "text-slate-500" : "font-medium"}`}>{c.nome}</span>
                                  <span className="shrink-0">{plural(c.qtd, "peça", "peças")} · {brl(c.venda)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="hidden overflow-x-auto rounded-3xl bg-white p-2 shadow-card md:block">
                    <table className="w-full" data-no-stack="">
                      <thead>
                        <tr>
                          <th className="th w-8">#</th>
                          <th className="th">Produto</th>
                          <th className="th text-right">Peças</th>
                          <th className="th text-right">Pedidos</th>
                          <th className="th text-right">Vendas</th>
                          <th className="th text-right">Comissão</th>
                          <th className="th text-right">Sobrou</th>
                          <th className="th text-right">Margem</th>
                          <th className="th w-6" />
                        </tr>
                      </thead>
                      <tbody>
                        {produtos.map((p, i) => {
                          const chave = `p:${p.chave}`;
                          const aberto = abertos.has(chave);
                          return (
                            <Fragment key={chave}>
                              <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" tabIndex={0} aria-expanded={aberto} onClick={() => alternar(chave)} onKeyDown={teclaAbrir(chave)}>
                                <td className="td text-slate-400">{i + 1}</td>
                                <td className="td max-w-[380px] truncate font-medium" title={p.produto}>
                                  {p.produto}
                                  {p.sku && <span className="ml-1.5 text-[11px] font-normal text-slate-400">{p.sku}</span>}
                                </td>
                                <td className="td text-right">{p.qtd}</td>
                                <td className="td text-right">{p.pedidos}</td>
                                <td className="td text-right">{brl(p.venda)}</td>
                                <td className="td text-right">{brl(p.afiliado)}</td>
                                <td className={`td text-right ${corSobra(p.sobra)}`}>{brl(p.sobra)}</td>
                                <td className="td text-right">{pct(p.margem)}</td>
                                <td className="td text-slate-400">{aberto ? "▲" : "▼"}</td>
                              </tr>
                              {aberto && (
                                <tr className="bg-slate-50">
                                  <td className="px-4 pb-3 pt-1" colSpan={9}>
                                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Quem mais vendeu este produto</p>
                                    <ul className="divide-y divide-slate-100 text-xs">
                                      {p.criadores.map((c) => (
                                        <li key={c.nome} className="flex items-baseline justify-between gap-3 py-1.5">
                                          <span className={c.semArroba ? "text-slate-500" : "font-medium"}>{c.nome}</span>
                                          <span>{plural(c.qtd, "peça", "peças")} · {brl(c.venda)}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          <p className="text-xs text-slate-500">
            Ofertas relâmpago dos criadores e duplicação ficam em{" "}
            <Link href="/dashboard/promocoes/tiktok?aba=afiliados" className="font-medium text-brand underline">Promoções → TikTok Shop → Afiliados</Link>. Os pedidos com o @ de cada criador também aparecem em{" "}
            <Link href="/dashboard/pedidos" className="font-medium text-brand underline">Pedidos</Link>.
          </p>
        </>
      )}
    </div>
  );
}
