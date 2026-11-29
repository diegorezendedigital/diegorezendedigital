"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/supabase/client";
import { brl, pct } from "@/lib/types";
import NovaPromocao from "./NovaPromocao";
import RoboTT from "./RoboTT";
import { AVISO_PERMISSAO, dataHora, faltaPermissao, msgErro, TIPOS, type Sku } from "./util";

type Loja = { shop_id: string; shop_name: string | null; store_name?: string | null };
type Atividade = { id: string; titulo: string; tipo: string; status: string; nivel: string; inicio: number; fim: number; criada: number };
type Item = { id: string; produto_id: string; nivel: "produto" | "sku"; preco: number | null; desconto: string | null; limite: number | null; limite_por_cliente: number | null };
type Detalhe = Atividade & { itens: Item[]; amostra: Record<string, unknown> | null };
type Lista = { atividades: Atividade[]; contagem: { ativas: number; encerradas: number }; erros: Record<string, string>; amostra: Record<string, unknown> | null };
type PaginaSkus = { skus: Sku[]; cursor: string; total: number; amostra: Record<string, unknown> | null };
type Aba = "promocoes" | "produtos" | "automatico";
type Filtro = "todos" | "folga" | "abaixo" | "sem_custo";

const STATUS: Record<string, [string, string]> = {
  ONGOING: ["Acontecendo", "bg-emerald-50 text-emerald-700"],
  NOT_START: ["Programada", "bg-sky-50 text-sky-700"],
  DRAFT: ["Rascunho", "bg-amber-50 text-amber-700"],
  EXPIRED: ["Encerrada", "bg-slate-100 text-slate-500"],
  DEACTIVATED: ["Desativada", "bg-slate-100 text-slate-500"],
};
// Promoção que ainda dá para encerrar na TikTok (acontecendo ou programada)
const encerravel = (status: string) => /^(ONGOING|NOT_START)/i.test(status);

function Selo({ status }: { status: string }) {
  const [texto, cor]: [string, string] = STATUS[status.toUpperCase()] ?? [status || "—", "bg-slate-100 text-slate-600"];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cor}`}>{texto}</span>;
}

export default function PromocoesTikTokPage() {
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [loja, setLoja] = useState("");
  const [aba, setAba] = useState<Aba>("promocoes");
  const [erro, setErro] = useState("");

  // Promoções da loja
  const [periodo, setPeriodo] = useState<"ativas" | "encerradas">("ativas");
  const [lista, setLista] = useState<Lista | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [detalhes, setDetalhes] = useState<Record<string, Detalhe | { erro: string } | "carregando">>({});

  // Produtos e margem
  const [skus, setSkus] = useState<Sku[]>([]);
  const [cursor, setCursor] = useState("");
  const [total, setTotal] = useState(0);
  const [iniciado, setIniciado] = useState(false);
  const [carregandoSkus, setCarregandoSkus] = useState(false);
  const [erroSkus, setErroSkus] = useState("");
  const [amostraSku, setAmostraSku] = useState<Record<string, unknown> | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState("");
  const [encerrando, setEncerrando] = useState("");

  useEffect(() => {
    apiFetch<{ accounts: Loja[] }>("/api/tiktok/accounts")
      .then((r) => {
        setLojas(r.accounts ?? []);
        if (r.accounts?.[0]) setLoja(r.accounts[0].shop_id);
      })
      .catch((e) => setErro(msgErro(e)));
  }, []);

  const carregar = useCallback(async () => {
    if (!loja) return;
    setCarregando(true);
    setErro("");
    try {
      setLista(await apiFetch<Lista>(`/api/tiktok/promocoes?shop_id=${loja}&periodo=${periodo}`));
    } catch (e) {
      setErro(msgErro(e));
      setLista(null);
    } finally {
      setCarregando(false);
    }
  }, [loja, periodo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Trocar de loja começa a lista de produtos do zero
  useEffect(() => {
    setSkus([]);
    setCursor("");
    setTotal(0);
    setIniciado(false);
    setErroSkus("");
    setAmostraSku(null);
    setDetalhes({});
    setAberta(null);
    setMarcados(new Set());
    setAviso("");
  }, [loja]);

  async function carregarSkus(todos: boolean) {
    if (!loja) return;
    setCarregandoSkus(true);
    setErroSkus("");
    try {
      let cur = cursor;
      let acumulado = skus;
      let paginas = 0;
      do {
        const r = await apiFetch<PaginaSkus>(`/api/tiktok/promocoes/produtos?shop_id=${loja}&cursor=${encodeURIComponent(cur)}`);
        acumulado = [...acumulado, ...r.skus];
        cur = r.cursor;
        setSkus(acumulado);
        setCursor(cur);
        setTotal(r.total);
        if (r.amostra) setAmostraSku((a) => a ?? r.amostra);
        paginas++;
      } while (todos && cur && paginas < 40);
    } catch (e) {
      setErroSkus(msgErro(e));
    } finally {
      setCarregandoSkus(false);
    }
  }

  useEffect(() => {
    if (aba === "produtos" && loja && !iniciado) {
      setIniciado(true);
      carregarSkus(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, loja, iniciado]);

  async function verProdutos(id: string) {
    if (aberta === id) return setAberta(null);
    setAberta(id);
    if (detalhes[id] && detalhes[id] !== "carregando" && !("erro" in (detalhes[id] as object))) return;
    setDetalhes((d) => ({ ...d, [id]: "carregando" }));
    try {
      const r = await apiFetch<Detalhe>(`/api/tiktok/promocoes/${encodeURIComponent(id)}?shop_id=${loja}`);
      setDetalhes((d) => ({ ...d, [id]: r }));
    } catch (e) {
      setDetalhes((d) => ({ ...d, [id]: { erro: msgErro(e) } }));
    }
  }

  async function encerrar(a: Atividade) {
    if (!confirm(`Encerrar a promoção “${a.titulo || a.id}”?\n\nOs produtos voltam ao preço normal na TikTok Shop.`)) return;
    setEncerrando(a.id);
    setAviso("");
    setErro("");
    try {
      await apiFetch("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "encerrar", shop_id: loja, id: a.id }) });
      setAviso(`Promoção “${a.titulo || a.id}” encerrada.`);
      await carregar();
    } catch (e) {
      setErro(msgErro(e));
    } finally {
      setEncerrando("");
    }
  }

  const alternarMarca = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // Nome do produto/SKU a partir dos produtos já carregados na outra aba
  const nomes = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of skus) {
      m.set(s.sku_id, [s.titulo, s.variacao].filter(Boolean).join(" · "));
      if (!m.has(s.produto_id)) m.set(s.produto_id, s.titulo);
    }
    return m;
  }, [skus]);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return skus.filter((s) => {
      if (q && !`${s.titulo} ${s.variacao} ${s.seller_sku} ${s.sku_id}`.toLowerCase().includes(q)) return false;
      if (filtro === "folga") return (s.desconto_max ?? 0) >= 5;
      if (filtro === "abaixo") return s.margem != null && s.margem < s.minimo;
      if (filtro === "sem_custo") return s.custo == null;
      return true;
    });
  }, [skus, busca, filtro]);

  const escolhidos = useMemo(() => skus.filter((s) => marcados.has(s.sku_id)), [skus, marcados]);
  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every((s) => marcados.has(s.sku_id));
  const marcarVisiveis = (ligar: boolean) =>
    setMarcados((m) => {
      const n = new Set(m);
      for (const s of visiveis) {
        if (ligar) n.add(s.sku_id);
        else n.delete(s.sku_id);
      }
      return n;
    });
  const marcarComFolga = () =>
    setMarcados((m) => {
      const n = new Set(m);
      for (const s of visiveis) if ((s.desconto_max ?? 0) >= 1) n.add(s.sku_id);
      return n;
    });

  const resumo = useMemo(
    () => ({
      semCusto: skus.filter((s) => s.custo == null).length,
      abaixo: skus.filter((s) => s.margem != null && s.margem < s.minimo).length,
      folga: skus.filter((s) => (s.desconto_max ?? 0) >= 5).length,
    }),
    [skus]
  );

  const errosLista = Object.entries(lista?.erros ?? {});

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Central de promoções · TikTok Shop</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Veja as promoções da sua loja na TikTok Shop, quanto de desconto cada produto aguenta sem passar da margem mínima, crie promoção só com os produtos que mantêm a margem e deixe o robô fazer isso todo dia.
        </p>
      </div>

      {lojas.length === 0 && !erro ? (
        <div className="card text-sm text-slate-600">
          Nenhuma loja da TikTok Shop conectada. <Link href="/dashboard/integracoes" className="text-brand underline">Conectar em Integrações</Link>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Loja</label>
            <select className="input" value={loja} onChange={(e) => setLoja(e.target.value)}>
              {lojas.map((l) => (
                <option key={l.shop_id} value={l.shop_id}>{l.store_name || l.shop_name || l.shop_id}</option>
              ))}
            </select>
          </div>
          <button onClick={carregar} disabled={carregando} className="btn-ghost">{carregando ? "Atualizando…" : "Atualizar"}</button>
        </div>
      )}

      {erro && <div className="card border-red-200 bg-red-50 text-sm text-red-700">{erro}</div>}

      {loja && (
        <>
          <div className="flex flex-wrap gap-2" role="tablist">
            {([["promocoes", "Promoções da loja"], ["produtos", "Produtos e margem"], ["automatico", "Automático"]] as [Aba, string][]).map(([id, nome]) => (
              <button
                key={id}
                role="tab"
                aria-selected={aba === id}
                onClick={() => {
                  setAba(id);
                  setAviso("");
                }}
                className={`rounded-full px-4 py-2 text-sm font-medium ${aba === id ? "bg-brand text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}
              >
                {nome}
                {id === "promocoes" && lista && <span className="ml-1 opacity-70">{lista.contagem.ativas}</span>}
              </button>
            ))}
          </div>

          {aba === "promocoes" && (
            <>
              <div className="flex rounded-xl bg-white p-1 shadow-sm w-fit">
                {(["ativas", "encerradas"] as const).map((p) => (
                  <button key={p} onClick={() => setPeriodo(p)} className={`rounded-lg px-4 py-2 text-sm font-medium ${periodo === p ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                    {p === "ativas" ? "Acontecendo e programadas" : "Encerradas"}
                  </button>
                ))}
              </div>

              {aviso && <div className="card border-emerald-200 bg-emerald-50 text-sm text-emerald-800">{aviso}</div>}

              {errosLista.length > 0 && errosLista.every(([, v]) => faltaPermissao(v)) && (
                <div className="card border-amber-200 bg-amber-50 text-sm text-amber-800">{AVISO_PERMISSAO} (Permissão de promoções.)</div>
              )}
              {errosLista.length > 0 && !errosLista.every(([, v]) => faltaPermissao(v)) && (
                <div className="card border-amber-200 bg-amber-50 text-sm text-amber-800">
                  A TikTok não liberou parte da consulta de promoções:
                  <ul className="mt-1 list-disc pl-5">
                    {errosLista.map(([k, v]) => (
                      <li key={k}><span className="font-medium">{k}</span>: {v}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="card overflow-x-auto p-0 tabela-pro">
                {carregando ? (
                  <p className="p-5 text-sm text-slate-500">Carregando…</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="th">Promoção</th><th className="th">Tipo</th><th className="th">Início</th><th className="th">Fim</th><th className="th">Situação</th><th className="th"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista?.atividades.length ? (
                        lista.atividades.map((a) => {
                          const d = detalhes[a.id];
                          return (
                            <Fragment key={a.id}>
                              <tr className="border-t border-slate-100">
                                <td className="td font-medium">{a.titulo || a.id}</td>
                                <td className="td">{TIPOS[a.tipo] ?? a.tipo}{a.nivel === "VARIATION" ? " · por variação" : ""}</td>
                                <td className="td">{dataHora(a.inicio)}</td>
                                <td className="td">{dataHora(a.fim)}</td>
                                <td className="td"><Selo status={a.status} /></td>
                                <td className="td whitespace-nowrap text-right">
                                  <button className="btn-ghost" onClick={() => verProdutos(a.id)}>{aberta === a.id ? "Fechar" : "Ver produtos"}</button>
                                  {encerravel(a.status) && (
                                    <button className="btn-ghost ml-1 text-red-700" disabled={encerrando === a.id} onClick={() => encerrar(a)}>{encerrando === a.id ? "Encerrando…" : "Encerrar"}</button>
                                  )}
                                </td>
                              </tr>
                              {aberta === a.id && (
                                <tr className="bg-slate-50">
                                  <td className="td" colSpan={6}>
                                    {d === "carregando" || !d ? (
                                      <span className="text-slate-500">Carregando produtos…</span>
                                    ) : "erro" in d ? (
                                      <span className="text-red-700">{d.erro}</span>
                                    ) : d.itens.length === 0 ? (
                                      <span className="text-slate-500">Nenhum produto nesta promoção.</span>
                                    ) : (
                                      <table className="w-full text-sm">
                                        <thead>
                                          <tr><th className="th">Produto</th><th className="th text-right">Preço na promoção</th><th className="th text-right">Desconto</th><th className="th text-right">Unidades</th><th className="th text-right">Limite por cliente</th></tr>
                                        </thead>
                                        <tbody>
                                          {d.itens.map((i) => (
                                            <tr key={`${i.produto_id}-${i.id}`} className="border-t border-slate-200">
                                              <td className="td whitespace-normal">
                                                {nomes.get(i.id) ?? nomes.get(i.produto_id) ?? <span className="font-mono text-xs text-slate-500">{i.nivel === "sku" ? `SKU ${i.id}` : `Produto ${i.id}`}</span>}
                                              </td>
                                              <td className="td text-right">{i.preco != null ? brl(i.preco) : "—"}</td>
                                              <td className="td text-right">{i.desconto != null ? `${i.desconto}%` : "—"}</td>
                                              <td className="td text-right">{i.limite ?? "sem limite"}</td>
                                              <td className="td text-right">{i.limite_por_cliente ?? "sem limite"}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })
                      ) : (
                        <tr><td className="td text-slate-500" colSpan={6}>{errosLista.length ? "Não foi possível ler as promoções." : periodo === "ativas" ? "Nenhuma promoção acontecendo ou programada." : "Nenhuma promoção encerrada."}</td></tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
              {lista?.amostra && (
                <details className="card text-xs text-slate-600">
                  <summary className="cursor-pointer font-medium">Detalhes técnicos (resposta da TikTok)</summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(lista.amostra, null, 2)}</pre>
                </details>
              )}
            </>
          )}

          {aba === "automatico" && <RoboTT key={loja} loja={loja} />}

          {aba === "produtos" && (
            <>
              {aviso && <div className="card border-emerald-200 bg-emerald-50 text-sm text-emerald-800">{aviso}</div>}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="card"><p className="text-xs text-slate-500">SKUs carregados</p><p className="text-2xl font-semibold">{skus.length}{total ? <span className="text-sm font-normal text-slate-500"> de {total} produtos</span> : null}</p></div>
                <div className="card"><p className="text-xs text-slate-500">Com folga para desconto (5% ou mais)</p><p className="text-2xl font-semibold text-emerald-700">{resumo.folga}</p></div>
                <div className="card"><p className="text-xs text-slate-500">Abaixo da margem mínima hoje</p><p className="text-2xl font-semibold text-red-700">{resumo.abaixo}</p></div>
                <div className="card"><p className="text-xs text-slate-500">Sem custo no armazém</p><p className="text-2xl font-semibold text-amber-700">{resumo.semCusto}</p></div>
              </div>

              {escolhidos.length > 0 && (
                <NovaPromocao
                  loja={loja}
                  escolhidos={escolhidos}
                  limpar={() => setMarcados(new Set())}
                  aoCriar={(mensagem) => {
                    setMarcados(new Set());
                    setAviso(mensagem);
                    carregar();
                  }}
                />
              )}

              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1">
                  <label className="label">Buscar</label>
                  <input className="input" placeholder="Nome, SKU ou variação" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {([["todos", "Todos"], ["folga", "Com folga"], ["abaixo", "Abaixo do mínimo"], ["sem_custo", "Sem custo"]] as [Filtro, string][]).map(([id, nome]) => (
                    <button key={id} onClick={() => setFiltro(id)} className={`rounded-full px-4 py-2 text-sm font-medium ${filtro === id ? "bg-brand text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}>{nome}</button>
                  ))}
                  <button onClick={marcarComFolga} className="rounded-full bg-white px-4 py-2 text-sm font-medium text-brand hover:bg-slate-100">Marcar os com folga</button>
                </div>
              </div>

              {erroSkus && (
                faltaPermissao(erroSkus)
                  ? <div className="card border-amber-200 bg-amber-50 text-sm text-amber-800">{AVISO_PERMISSAO} (Permissão de produtos.)</div>
                  : <div className="card border-red-200 bg-red-50 text-sm text-red-700">{erroSkus}</div>
              )}

              <div className="card overflow-x-auto p-0 tabela-pro">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="th w-8"><input type="checkbox" aria-label="Marcar todos os produtos da lista" checked={todosVisiveisMarcados} onChange={(e) => marcarVisiveis(e.target.checked)} /></th>
                      <th className="th">Produto</th><th className="th">SKU</th><th className="th text-right">Preço hoje</th><th className="th text-right">Custo</th>
                      <th className="th text-right">Margem hoje</th><th className="th text-right">Margem mínima</th><th className="th text-right">Desconto máximo</th><th className="th text-right">Preço mínimo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.length ? (
                      visiveis.map((s) => {
                        const abaixo = s.margem != null && s.margem < s.minimo;
                        return (
                          <tr key={s.sku_id} className="border-t border-slate-100">
                            <td className="td"><input type="checkbox" aria-label={`Marcar ${s.titulo}`} checked={marcados.has(s.sku_id)} onChange={() => alternarMarca(s.sku_id)} /></td>
                            <td className="td max-w-[320px] whitespace-normal">
                              <span className="font-medium">{s.titulo}</span>
                              {s.variacao && <span className="block text-xs text-slate-500">{s.variacao}</span>}
                            </td>
                            <td className="td font-mono text-xs">{s.seller_sku || s.sku_id}{s.promo_auto && <span className="ml-1 rounded bg-emerald-50 px-1 text-[10px] font-sans font-medium text-emerald-700">Promo auto</span>}</td>
                            <td className="td text-right">{s.preco > 0 ? brl(s.preco) : "—"}</td>
                            <td className="td text-right">{s.custo != null ? brl(s.custo) : <span className="text-amber-700">sem custo</span>}</td>
                            <td className={`td text-right font-medium ${s.margem == null ? "text-slate-400" : abaixo ? "text-red-700" : "text-emerald-700"}`}>{s.margem != null ? pct(s.margem) : "—"}</td>
                            <td className="td text-right">{pct(s.minimo)}</td>
                            <td className="td text-right font-medium">{s.desconto_max != null ? (s.desconto_max > 0 ? pct(s.desconto_max) : "sem folga") : "—"}</td>
                            <td className="td text-right">{s.preco_minimo != null ? brl(s.preco_minimo) : "—"}</td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr><td className="td text-slate-500" colSpan={9}>{carregandoSkus ? "Carregando produtos…" : skus.length ? "Nenhum produto neste filtro." : "Nenhum produto ativo encontrado."}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {cursor && (
                  <>
                    <button className="btn-ghost" disabled={carregandoSkus} onClick={() => carregarSkus(false)}>{carregandoSkus ? "Carregando…" : "Carregar mais"}</button>
                    <button className="btn-ghost" disabled={carregandoSkus} onClick={() => carregarSkus(true)}>Carregar todos</button>
                  </>
                )}
                {!cursor && skus.length > 0 && <span className="text-sm text-slate-500">Todos os produtos ativos foram carregados.</span>}
              </div>
              <p className="max-w-3xl text-xs text-slate-500">
                A margem usa o custo do armazém (ligado pelo SKU), o imposto da empresa e a tabela de taxas da TikTok Shop no preço. A margem mínima é a do SKU no armazém (“Margem mínima da promoção”) ou 10% quando o SKU não tem uma.
                O desconto máximo é o quanto dá para baixar o preço de hoje sem a margem passar da mínima.
              </p>
              {amostraSku && (
                <details className="card text-xs text-slate-600">
                  <summary className="cursor-pointer font-medium">Detalhes técnicos (resposta da TikTok)</summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(amostraSku, null, 2)}</pre>
                </details>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
