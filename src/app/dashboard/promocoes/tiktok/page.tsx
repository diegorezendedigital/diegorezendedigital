"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/supabase/client";
import { brl, pct } from "@/lib/types";
import AdsTT from "./AdsTT";
import AfiliadosTT from "./AfiliadosTT";
import CriarTT, { type AbaTT } from "./CriarTT";
import ListaPromocoes from "./ListaPromocoes";
import NovaPromocao from "./NovaPromocao";
import RoboTT from "./RoboTT";
import { AVISO_PERMISSAO, CONFIG_MARGEM_PADRAO, faltaPermissao, msgErro, TIPOS, type Atividade, type ConfigMargem, type Sku } from "./util";

type Loja = { shop_id: string; shop_name: string | null; store_name?: string | null };
type Lista = { atividades: Atividade[]; contagem: { ativas: number; encerradas: number }; erros: Record<string, string>; amostra: Record<string, unknown> | null };
type PaginaSkus = { skus: Sku[]; cursor: string; total: number; amostra: Record<string, unknown> | null };
type Filtro = "todos" | "folga" | "abaixo" | "sem_custo";

const ABAS: [AbaTT, string][] = [
  ["criar", "Criar promoção"],
  ["loja", "Promoções da loja"],
  ["relampago", "Ofertas relâmpago"],
  ["afiliados", "Afiliados"],
  ["live", "Ofertas de LIVE"],
  ["produtos", "Produtos e margem"],
  ["regras", "Regras"],
];

export default function PromocoesTikTokPage() {
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [loja, setLoja] = useState("");
  const [aba, setAba] = useState<AbaTT>("criar");
  const [tipoNovo, setTipoNovo] = useState("");
  const [erro, setErro] = useState("");

  // Link vindo da aba Afiliados TikTok (/dashboard/promocoes/tiktok?aba=afiliados) abre direto nas ofertas dos afiliados
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("aba") === "afiliados") setAba("afiliados");
    } catch {
      /* sem endereço legível: abre na aba normal */
    }
  }, []);

  // Promoções da loja
  const [periodo, setPeriodo] = useState<"ativas" | "encerradas">("ativas");
  const [lista, setLista] = useState<Lista | null>(null);
  const [carregando, setCarregando] = useState(false);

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

  const avisar = useCallback((mensagem: string, comoErro?: boolean) => {
    if (comoErro) {
      setAviso("");
      setErro(mensagem);
    } else {
      setErro("");
      setAviso(mensagem);
    }
  }, []);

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

  // A TikTok não diz se a oferta relâmpago é de afiliado ou de LIVE: a origem que o usuário marca fica salva neste navegador e vale sobre a detectada
  const [marcas, setMarcas] = useState<Record<string, Atividade["origem"]>>({});
  useEffect(() => {
    try {
      setMarcas(JSON.parse(localStorage.getItem(`promo-origem:${loja}`) || "{}"));
    } catch {
      setMarcas({});
    }
  }, [loja]);
  const marcar = (id: string, origem: Atividade["origem"] | "") => {
    setMarcas((m) => {
      const novo = { ...m };
      if (origem) novo[id] = origem;
      else delete novo[id];
      try {
        localStorage.setItem(`promo-origem:${loja}`, JSON.stringify(novo));
      } catch {
        /* ignora */
      }
      return novo;
    });
  };
  // Configuração da margem por origem (comissão do afiliado e ROAS), salva neste navegador por loja
  const [cfgMargem, setCfgMargem] = useState<ConfigMargem>(CONFIG_MARGEM_PADRAO);
  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(`promo-margem:${loja}`) || "null");
      setCfgMargem(salvo ? { ...CONFIG_MARGEM_PADRAO, ...salvo } : CONFIG_MARGEM_PADRAO);
    } catch {
      setCfgMargem(CONFIG_MARGEM_PADRAO);
    }
  }, [loja]);
  const mudarCfgMargem = (c: ConfigMargem) => {
    setCfgMargem(c);
    try {
      localStorage.setItem(`promo-margem:${loja}`, JSON.stringify(c));
    } catch {
      /* ignora */
    }
  };
  // Famílias: as cópias feitas com Duplicar pertencem à oferta de origem. O vínculo fica salvo neste navegador; as cópias antigas são achadas pelo título (original + " · dd-mm hh\hmm")
  const [familias, setFamilias] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      setFamilias(JSON.parse(localStorage.getItem(`promo-familia:${loja}`) || "{}"));
    } catch {
      setFamilias({});
    }
  }, [loja]);
  const vincularFamilia = (filhos: string[], raiz: string) => {
    setFamilias((f) => {
      const novo = { ...f };
      filhos.forEach((id) => {
        if (id !== raiz) novo[id] = raiz;
      });
      try {
        localStorage.setItem(`promo-familia:${loja}`, JSON.stringify(novo));
      } catch {
        /* ignora */
      }
      return novo;
    });
  };
  const errosLista = Object.entries(lista?.erros ?? {});
  const atividadesEf = (lista?.atividades ?? []).map((x) => (x.tipo === "FLASHSALE" && marcas[x.id] ? { ...x, origem: marcas[x.id] } : x));
  const doTipo = (o: Atividade["origem"]) => atividadesEf.filter((x) => x.origem === o);
  const contagens: Partial<Record<AbaTT, number>> = { loja: doTipo("loja").length, relampago: doTipo("relampago").length, afiliados: doTipo("afiliado").length, live: doTipo("live").length };
  const ordemFim = (l: Atividade[]) => (periodo === "ativas" ? [...l].sort((x, y) => x.fim - y.fim) : l);
  const ehPromocoes = aba === "loja" || aba === "relampago" || aba === "afiliados" || aba === "live";

  const irPara = (destino: AbaTT, tipo?: string) => {
    setAba(destino);
    setAviso("");
    if (destino === "produtos") setTipoNovo(tipo ?? "");
  };

  const listaDaAba = (origem: Atividade["origem"], vazio: string, destacarFim = false) => (
    <ListaPromocoes
      loja={loja}
      atividades={ordemFim(doTipo(origem))}
      carregando={carregando}
      vazio={errosLista.length ? "Não foi possível ler as promoções." : vazio}
      nomes={nomes}
      destacarFim={destacarFim && periodo === "ativas"}
      aviso={avisar}
      aoMudar={carregar}
      marcar={marcar}
      familias={familias}
      vincularFamilia={vincularFamilia}
      origemAba={origem}
      cfgMargem={cfgMargem}
      mudarCfgMargem={mudarCfgMargem}
    />
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Central de promoções · TikTok Shop</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          As promoções da sua loja na TikTok Shop separadas por tipo, como no Seller Center. Tudo que cria ou duplica promoção aqui passa pela trava de margem mínima de cada SKU e só roda quando você clica no botão.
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
      {aviso && <div className="card border-emerald-200 bg-emerald-50 text-sm text-emerald-800">{aviso}</div>}

      {loja && (
        <>
          <div className="flex flex-wrap gap-2" role="tablist">
            {ABAS.map(([id, nome]) => (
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
                {contagens[id] != null && lista && <span className="ml-1 opacity-70">{contagens[id]}</span>}
              </button>
            ))}
          </div>

          {aba === "criar" && <CriarTT ir={irPara} />}

          {ehPromocoes && (
            <>
              <div className="flex rounded-xl bg-white p-1 shadow-sm w-fit">
                {(["ativas", "encerradas"] as const).map((p) => (
                  <button key={p} onClick={() => setPeriodo(p)} className={`rounded-lg px-4 py-2 text-sm font-medium ${periodo === p ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                    {p === "ativas" ? "Acontecendo e programadas" : "Encerradas"}
                  </button>
                ))}
              </div>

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
            </>
          )}

          {aba === "loja" && (
            <>
              <p className="max-w-3xl text-sm text-slate-600">Preço base da loja (preço fixo e desconto de produto, o preço “riscado”). Valem por um período longo e formam o preço de venda do dia a dia.</p>
              {listaDaAba("loja", periodo === "ativas" ? "Nenhuma promoção de preço base acontecendo ou programada." : "Nenhuma promoção de preço base encerrada.")}
            </>
          )}

          {aba === "relampago" && (
            <>
              <p className="max-w-3xl text-sm text-slate-600">Ofertas relâmpago da loja. As que encerram em até 24 h ficam destacadas e dá para duplicar todas de uma vez, só com os SKUs que ainda mantêm a margem mínima.</p>
              {listaDaAba("relampago", periodo === "ativas" ? "Nenhuma oferta relâmpago acontecendo ou programada." : "Nenhuma oferta relâmpago encerrada.", true)}
            </>
          )}

          {aba === "afiliados" && (
            <>
              <p className="max-w-3xl text-sm text-slate-600">Ofertas relâmpago dos afiliados (criadores). Veja quais estão encerrando e duplique a oferta com a trava de margem. Nada roda sozinho: você aperta o botão.</p>
              {listaDaAba("afiliado", periodo === "ativas" ? "A TikTok não informa qual oferta relâmpago é de afiliado. Em Ofertas relâmpago, use “Origem” na linha da oferta e escolha Afiliado: ela passa para esta aba, e a margem dos produtos já desconta a comissão de 8%." : "Nenhuma oferta de afiliado encerrada.", true)}
              <AfiliadosTT key={loja} loja={loja} />
              <AdsTT key={`ads-${loja}`} loja={loja} />
            </>
          )}

          {aba === "live" && (
            <>
              <p className="max-w-3xl text-sm text-slate-600">Ofertas relâmpago de LIVE da loja.</p>
              {listaDaAba("live", "A TikTok não informa qual oferta relâmpago é de LIVE. Em Ofertas relâmpago, use “Origem” na linha da oferta e escolha LIVE: ela passa para esta aba (e as cópias feitas com Duplicar herdam a marca).")}
            </>
          )}

          {ehPromocoes && lista?.amostra && (
            <details className="card text-xs text-slate-600">
              <summary className="cursor-pointer font-medium">Detalhes técnicos (resposta da TikTok)</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(lista.amostra, null, 2)}</pre>
            </details>
          )}

          {aba === "regras" && <RoboTT key={loja} loja={loja} />}

          {aba === "produtos" && (
            <>
              {tipoNovo && (
                <div className="card border-brand/30 text-sm">
                  Criando: <span className="font-medium">{TIPOS[tipoNovo] ?? tipoNovo}</span>. Marque os produtos abaixo e use “Calcular o que entra”. Só entram os SKUs que mantêm a margem mínima.
                </div>
              )}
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
                  tipoInicial={tipoNovo || undefined}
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
