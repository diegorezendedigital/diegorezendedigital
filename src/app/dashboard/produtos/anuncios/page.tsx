"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { Company, ContaML, Listing, Marketplace, Product, brl, campo, mensagemErro, num, pct } from "@/lib/types";
import { analisarAnuncio } from "@/lib/anuncio";

type Resultado = {
  listing_id: string;
  external_id: string;
  title: string;
  status: "aplicado" | "sugerido" | "sem_mudanca" | "ignorado" | "erro";
  old_price: number;
  new_price?: number;
  motivo?: string;
};

type Filtro = "todos" | "sem_produto" | "auto" | "margem_baixa";

const ROTULO: Record<Resultado["status"], string> = {
  aplicado: "Preço alterado",
  sugerido: "Sugerido",
  sem_mudanca: "Sem mudança",
  ignorado: "Ignorado",
  erro: "Erro",
};

// Seletor de produto leve: mostra só o produto escolhido e abre a lista (com busca) apenas ao clicar.
// Um <select> com todos os produtos em cada linha deixava a página pesada e travada.
function SeletorProduto({ produtos, valor, onChange }: { produtos: Product[]; valor: string | null; onChange: (id: string | null) => void }) {
  const [aberto, setAberto] = useState(false);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const atual = valor ? produtos.find((p) => p.id === valor) : undefined;
  const lista = useMemo(() => {
    if (!aberto) return [] as Product[];
    const ts = q.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    return produtos.filter((p) => ts.length === 0 || ts.some((t) => `${p.sku} ${p.name}`.toLowerCase().includes(t))).slice(0, 40);
  }, [aberto, q, produtos]);
  return (
    <>
      <button
        type="button"
        className={`input w-52 truncate py-1 text-left ${valor ? "" : "border-gold"}`}
        title={atual ? `${atual.sku} · ${atual.name}` : "Escolher produto"}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ x: r.left, y: Math.min(r.bottom + 4, window.innerHeight - 330) });
          setQ("");
          setAberto(true);
        }}
      >
        {atual ? `${atual.sku} · ${atual.name}` : "Escolher produto…"}
      </button>
      {aberto && pos && (
        <div className="fixed inset-0 z-50" onClick={() => setAberto(false)}>
          <div className="absolute w-80 rounded-2xl bg-white p-2 shadow-card ring-1 ring-slate-200" style={{ left: pos.x, top: pos.y }} onClick={(e) => e.stopPropagation()}>
            <input autoFocus className="input mb-2 py-1" placeholder="Buscar SKU ou nome (vírgula separa)" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="max-h-64 overflow-y-auto">
              <button type="button" className="block w-full rounded-lg px-3 py-1.5 text-left text-sm text-slate-500 hover:bg-slate-100" onClick={() => { onChange(null); setAberto(false); }}>
                — Sem produto —
              </button>
              {lista.map((p) => (
                <button key={p.id} type="button" className={`block w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-slate-100 ${p.id === valor ? "bg-brand-light font-medium" : ""}`} onClick={() => { onChange(p.id); setAberto(false); }}>
                  <span className="font-mono text-xs">{p.sku}</span> · {p.name}
                </button>
              ))}
              {lista.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">Nenhum produto encontrado.</p>}
              {lista.length === 40 && <p className="px-3 py-1 text-xs text-slate-400">Mostrando 40. Digite para filtrar.</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function AnunciosPage() {
  const [anuncios, setAnuncios] = useState<Listing[]>([]);
  const [produtos, setProdutos] = useState<Product[]>([]);
  const [empresas, setEmpresas] = useState<Company[]>([]);
  const [mps, setMps] = useState<Marketplace[]>([]);
  const [contas, setContas] = useState<ContaML[]>([]);
  const [lojasShopee, setLojasShopee] = useState<{ shop_id: string; shop_name: string | null; store_name?: string | null }[]>([]);
  const [lojasTT, setLojasTT] = useState<{ shop_id: string; shop_name: string | null; store_name?: string | null }[]>([]);
  // Importar anúncios: escolhe o marketplace e as lojas/contas
  const [modalImp, setModalImp] = useState<{ acao: "importar" | "vincular"; mp: "mercado_livre" | "tiktok_shop" | "shopee"; sel: string[] } | null>(null);
  // Barra de progresso única para toda operação longa desta tela
  const [barra, setBarra] = useState<{ texto: string; pct: number } | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const realRef = useRef(false);
  const iniciarBarra = (texto: string) => {
    realRef.current = false;
    if (tickRef.current) clearInterval(tickRef.current);
    setBarra({ texto, pct: 2 });
    tickRef.current = setInterval(() => setBarra((b) => (b && !realRef.current ? { ...b, pct: b.pct + (92 - b.pct) * 0.05 } : b)), 500);
  };
  const atualizarBarra = (texto: string, pct: number) => {
    realRef.current = true;
    setBarra({ texto, pct: Math.max(2, Math.min(99, pct)) });
  };
  const fecharBarra = () => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    setBarra((b) => (b ? { ...b, pct: 100 } : b));
    setTimeout(() => setBarra(null), 800);
  };
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [mpAtivo, setMpAtivo] = useState("mercado_livre");
  const [mapa, setMapa] = useState<"todos" | "nao" | "sim">("todos");
  const [busca, setBusca] = useState("");
  const [familia, setFamilia] = useState<string | null>(null);
  const [agrupar, setAgrupar] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [procurando, setProcurando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [trabalhando, setTrabalhando] = useState(false);
  const [resultados, setResultados] = useState<Resultado[]>([]);

  const [menor30, setMenor30] = useState<Record<string, { preco: number; quando: string; vendas: number }>>({});
  const carregar = useCallback(async () => {
    // O banco devolve no máximo 1000 linhas por consulta: busca os anúncios em blocos.
    const todosAnuncios: Listing[] = [];
    let erroAnuncios = "";
    for (let i = 0; i < 20000; i += 1000) {
      const r = await supabase.from("listings").select("*").order("title").order("id").range(i, i + 999);
      if (r.error) {
        erroAnuncios = r.error.message;
        break;
      }
      todosAnuncios.push(...((r.data ?? []) as Listing[]));
      if ((r.data ?? []).length < 1000) break;
    }
    const [p, c, m] = await Promise.all([
      supabase.from("products").select("*").order("name"),
      supabase.from("companies").select("*").order("created_at"),
      supabase.from("marketplaces").select("*"),
    ]);
    if (erroAnuncios) setErro(erroAnuncios);
    setAnuncios(todosAnuncios);
    // Menor preço por unidade vendido em cada anúncio nos últimos 30 dias (vem dos pedidos importados)
    const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
    const menor: Record<string, { preco: number; quando: string; vendas: number }> = {};
    for (let i = 0; i < 50000; i += 1000) {
      const r = await supabase.from("sales").select("listing_id, sale_price, quantity, sold_at").not("listing_id", "is", null).gte("sold_at", desde).order("id").range(i, i + 999);
      const lote = (r.data ?? []) as { listing_id: string; sale_price: number; quantity: number; sold_at: string }[];
      for (const v of lote) {
        const unit = Number(v.sale_price) / Math.max(Number(v.quantity) || 1, 1);
        if (!(unit > 0)) continue;
        const m = menor[v.listing_id];
        if (!m) menor[v.listing_id] = { preco: unit, quando: v.sold_at, vendas: 1 };
        else {
          m.vendas++;
          if (unit < m.preco) { m.preco = unit; m.quando = v.sold_at; }
        }
      }
      if (r.error || lote.length < 1000) break;
    }
    setMenor30(menor);
    setProdutos((p.data ?? []) as Product[]);
    setEmpresas((c.data ?? []) as Company[]);
    setMps((m.data ?? []) as Marketplace[]);
    try {
      setContas((await apiFetch<{ accounts: ContaML[] }>("/api/ml/accounts")).accounts);
    } catch {
      /* sem contas conectadas ou ainda sem a atualização do banco: a tela continua funcionando */
    }
    try {
      setLojasShopee((await apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/shopee/accounts")).accounts ?? []);
    } catch {
      /* sem lojas da Shopee */
    }
    try {
      setLojasTT((await apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/tiktok/accounts")).accounts ?? []);
    } catch {
      /* sem lojas da TikTok Shop */
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const prodPorId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);
  const empPorId = useMemo(() => new Map(empresas.map((c) => [c.id, c])), [empresas]);
  const empresaPadrao = empresas.find((c) => c.is_default) ?? null;

  const taxaPadrao = (l: Listing) => {
    const mp = mps.find((m) => m.id === l.marketplace_id);
    return { pct: mp ? Number(mp.commission_percent) + Number(mp.extra_percent) : 12, fixo: mp ? Number(mp.fixed_fee) : 6 };
  };

  const [qtd, setQtd] = useState(50);
  const [buscaAtiva, setBuscaAtiva] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca), 250);
    return () => clearTimeout(t);
  }, [busca]);
  const linhas = useMemo(() => {
    const termos = buscaAtiva.split(/[,\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    const lista = anuncios.filter((l) => l.marketplace_id === mpAtivo);
    if (agrupar) lista.sort((x, y) => (x.family_id ?? "~").localeCompare(y.family_id ?? "~") || (x.sku ?? "").localeCompare(y.sku ?? ""));
    return lista
      .map((l) => {
        const prod = l.product_id ? prodPorId.get(l.product_id) : undefined;
        const emp = (l.company_id && empPorId.get(l.company_id)) || empresaPadrao;
        return { l, prod, emp, a: analisarAnuncio(l, prod, emp, taxaPadrao(l)) };
      })
      .filter(({ l, a }) => {
        if (termos.length > 0) {
          const texto = `${l.title} ${l.external_id} ${l.sku ?? ""} ${l.family_name ?? ""} ${(l.product_id ? prodPorId.get(l.product_id)?.sku : "") ?? ""}`.toLowerCase();
          if (!termos.some((t) => texto.includes(t))) return false;
        }
        if (familia && l.family_id !== familia) return false;
        if (mapa === "nao" && l.product_id) return false;
        if (mapa === "sim" && !l.product_id) return false;
        if (filtro === "sem_produto") return !l.product_id;
        if (filtro === "auto") return l.auto_price;
        if (filtro === "margem_baixa") return !!a && a.margem < Number(l.target_margin);
        return true;
      });
  }, [anuncios, prodPorId, empPorId, empresaPadrao, buscaAtiva, filtro, mps, mpAtivo, mapa, familia, agrupar]);
  useEffect(() => setQtd(50), [buscaAtiva, filtro, mpAtivo, mapa, familia, agrupar]);
  const contaFamilia = useMemo(() => {
    const m = new Map<string, number>();
    anuncios.forEach((x) => x.family_id && m.set(x.family_id, (m.get(x.family_id) ?? 0) + 1));
    return m;
  }, [anuncios]);

  // Abas: uma por marketplace; dentro dela, Todos / Não mapeado / Mapeado (com contagem)
  const abasMp = useMemo(() => {
    // Mercado Livre e Shopee sempre aparecem; os demais só quando já têm anúncios.
    const lista = mps.filter((m) => m.id === "mercado_livre" || m.id === "shopee" || anuncios.some((l) => l.marketplace_id === m.id)).sort((a, b) => (a.id === "mercado_livre" ? -1 : b.id === "mercado_livre" ? 1 : a.name.localeCompare(b.name)));
    return lista.map((m) => ({ id: m.id, nome: m.name, total: anuncios.filter((l) => l.marketplace_id === m.id).length }));
  }, [mps, anuncios]);
  const doMp = useMemo(() => anuncios.filter((l) => l.marketplace_id === mpAtivo), [anuncios, mpAtivo]);
  const qtdMapeado = doMp.filter((l) => !!l.product_id).length;
  const nomeMpAtivo = mps.find((m) => m.id === mpAtivo)?.name ?? "marketplace";

  /* ---------- Importação do Mercado Livre ---------- */
  async function vincularPorSku(mp: "mercado_livre" | "tiktok_shop" | "shopee", lojas: string[]) {
    setErro("");
    setAviso("");
    setTrabalhando(true);
    const nomeMp = { mercado_livre: "Mercado Livre", tiktok_shop: "TikTok Shop", shopee: "Shopee" }[mp];
    const nomes = opcoesImp(mp).filter((o) => lojas.includes(o.id));
    iniciarBarra(`Vinculando por SKU (${nomeMp})…`);
    const t = { vinculados: 0, jaLigados: 0, semProduto: 0, semSku: 0, duplicados: 0, semAcesso: 0, parcial: false, faltando: [] as string[] };
    try {
      for (let i = 0; i < nomes.length; i++) {
        const o = nomes[i];
        atualizarBarra(`${nomeMp} · ${o.nome} (${i + 1} de ${nomes.length})…`, (i / nomes.length) * 100 + 3);
        const r = await apiFetch<{ analisados: number; jaLigados: number; vinculados: number; semSku: number; semProduto: number; duplicados: number; parcial: boolean; semAcesso: number; skusSemProduto: string[] }>("/api/ml/vincular-sku", {
          method: "POST",
          body: JSON.stringify({ marketplace: mp, lojas: [o.id] }),
        });
        t.vinculados += r.vinculados;
        t.jaLigados += r.jaLigados;
        t.semProduto += r.semProduto;
        t.semSku += r.semSku;
        t.duplicados += r.duplicados;
        t.semAcesso += r.semAcesso;
        t.parcial = t.parcial || r.parcial;
        t.faltando.push(...r.skusSemProduto);
        atualizarBarra(`${nomeMp} · ${o.nome} concluída`, ((i + 1) / nomes.length) * 100);
      }
      setAviso(
        `${nomeMp}: ${t.vinculados} anúncios ligados ao produto de mesmo SKU. ${t.jaLigados} já estavam ligados` +
          (t.semProduto > 0 ? `, ${t.semProduto} têm SKU sem produto igual no armazém (ex.: ${t.faltando.slice(0, 5).join(", ")})` : "") +
          (t.semSku > 0 ? `, ${t.semSku} estão sem SKU no marketplace` : "") +
          (t.duplicados > 0 ? `, ${t.duplicados} com SKU repetido em mais de um produto (não ligados)` : "") +
          (t.semAcesso > 0 ? `, ${t.semAcesso} de uma conta sem acesso (reconecte em Integrações)` : "") +
          "." +
          (t.parcial ? " A rodada foi parcial; clique de novo para continuar." : "")
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setTrabalhando(false);
      fecharBarra();
    }
  }

  async function puxarFrete() {
    setErro("");
    setAviso("");
    setTrabalhando(true);
    iniciarBarra("Puxando frete do Mercado Livre…");
    try {
      const r = await apiFetch<{ atualizados: number; semDados: number; gratisParaComprador: number; total: number }>("/api/ml/frete", {
        method: "POST",
        body: JSON.stringify({ forcar: true }),
      });
      setAviso(
        `Frete atualizado em ${r.atualizados} de ${r.total} anúncios (${r.gratisParaComprador} sem frete grátis, em que o comprador paga). ` +
          (r.semDados > 0 ? `${r.semDados} ainda sem vendas para calcular: sincronize os pedidos em Pedidos ou Integrações e tente de novo.` : "")
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setTrabalhando(false);
      fecharBarra();
    }
  }

  async function procurarNoML() {
    setErro("");
    setAviso("");
    setProcurando(true);
    try {
      const r = await apiFetch<{ encontrados: { id: string; sku: string }[]; notas: string[] }>("/api/ml/anuncios/buscar", { method: "POST", body: JSON.stringify({ termo: busca.split(/[,\n]/)[0] }) });
      if (r.encontrados.length === 0) setAviso(`O Mercado Livre não devolveu nada para essa busca.${r.notas.length ? " " + r.notas.join(" · ") : ""}`);
      else setAviso(`${r.encontrados.length} anúncio(s) trazidos do Mercado Livre (ex.: ${r.encontrados[0].id} · SKU ${r.encontrados[0].sku || "—"}).`);
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setProcurando(false);
    }
  }

  async function importarTikTok(escolhidas: string[]) {
    setErro("");
    setAviso("");
    if (lojasTT.length === 0) {
      setErro("Conecte uma loja da TikTok Shop em Integrações primeiro.");
      return;
    }
    setImportando(true);
    iniciarBarra("Importando anúncios do TikTok Shop…");
    let criados = 0;
    let atualizados = 0;
    try {
      for (const loja of lojasTT.filter((x) => escolhidas.includes(x.shop_id))) {
        const nome = loja.store_name || loja.shop_name || loja.shop_id;
        let lidos = 0;
        let cursor = "";
        for (;;) {
          const r: { created: number; updated: number; processed: number; total: number; cursor: string; has_more: boolean } = await apiFetch("/api/tiktok/anuncios", { method: "POST", body: JSON.stringify({ shop_id: loja.shop_id, cursor }) });
          criados += r.created;
          atualizados += r.updated;
          lidos += r.processed;
          cursor = r.cursor;
          setProgresso(`${nome} (TikTok Shop): ${lidos} anúncios lidos…`);
          atualizarBarra(`${nome} (TikTok Shop): ${lidos} de ${r.total || lidos} anúncios lidos`, r.total ? (lidos / r.total) * 100 : 50);
          if (!r.has_more) break;
        }
      }
      setAviso(`${criados} anúncios novos e ${atualizados} atualizados da TikTok Shop. Anúncios com SKU igual ao de um produto do armazém já vieram ligados a ele.`);
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(false);
      fecharBarra();
      setProgresso("");
    }
  }

  const opcoesImp = (mp: "mercado_livre" | "tiktok_shop" | "shopee") =>
    mp === "mercado_livre"
      ? contas.map((c) => ({ id: c.ml_user_id, nome: c.nickname ?? c.ml_user_id }))
      : mp === "shopee"
      ? lojasShopee.map((l) => ({ id: l.shop_id, nome: l.store_name || l.shop_name || l.shop_id }))
      : lojasTT.map((l) => ({ id: l.shop_id, nome: l.store_name || l.shop_name || l.shop_id }));
  const abrirModal = (acao: "importar" | "vincular") => {
    const mp = (["mercado_livre", "tiktok_shop", "shopee"] as const).find((x) => x === mpAtivo) ?? "mercado_livre";
    setModalImp({ acao, mp, sel: opcoesImp(mp).map((o) => o.id) });
  };
  const abrirImportar = () => abrirModal("importar");
  async function confirmarImportar() {
    if (!modalImp || modalImp.sel.length === 0) return;
    const { mp, sel, acao } = modalImp;
    setModalImp(null);
    if (acao === "vincular") await vincularPorSku(mp, sel);
    else if (mp === "mercado_livre") await importar(sel);
    else if (mp === "shopee") await importarShopee(sel);
    else await importarTikTok(sel);
  }

  async function importarShopee(escolhidas?: string[]) {
    setErro("");
    setAviso("");
    if (lojasShopee.length === 0) {
      setErro("Conecte uma loja da Shopee em Integrações primeiro.");
      return;
    }
    setImportando(true);
    iniciarBarra("Importando anúncios do Shopee…");
    let criados = 0;
    let atualizados = 0;
    try {
      for (const loja of lojasShopee.filter((x) => !escolhidas || escolhidas.includes(x.shop_id))) {
        const nome = loja.store_name || loja.shop_name || loja.shop_id;
        let lidos = 0;
        for (const status of ["NORMAL", "UNLIST"]) {
          let offset = 0;
          for (;;) {
            let r: { created: number; updated: number; processed: number; total: number; next_offset: number; has_more: boolean };
            try {
              r = await apiFetch("/api/shopee/anuncios", { method: "POST", body: JSON.stringify({ shop_id: loja.shop_id, status, offset }) });
            } catch (e) {
              if (status === "NORMAL") throw e;
              break; // desativados são extras: se falhar, segue com o resto
            }
            criados += r.created;
            atualizados += r.updated;
            lidos += r.processed;
            offset = r.next_offset;
            setProgresso(`${nome} (Shopee): ${lidos} anúncios lidos…`);
            atualizarBarra(`${nome} (Shopee): ${lidos} anúncios lidos`, status === "NORMAL" && r.total ? (lidos / r.total) * 100 : 95);
            if (!r.has_more) break;
          }
        }
      }
      setAviso(`${criados} anúncios novos e ${atualizados} atualizados da Shopee. Anúncios com SKU igual ao de um produto do armazém já vieram ligados a ele.`);
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(false);
      fecharBarra();
      setProgresso("");
    }
  }

  async function importar(escolhidas?: string[]) {
    setErro("");
    setAviso("");
    if (contas.length === 0) {
      setErro("Conecte uma conta do Mercado Livre em Integrações primeiro.");
      return;
    }
    setImportando(true);
    iniciarBarra("Importando anúncios do Mercado Livre…");
    let criados = 0;
    let atualizados = 0;
    try {
      // Todos os anúncios (ativos, pausados e em revisão) de cada conta, 300 por chamada.
      for (const conta of contas.filter((x) => !escolhidas || escolhidas.includes(x.ml_user_id))) {
        let lidos = 0;
        for (const status of ["active", "paused", "under_review"]) {
          let scroll: string | null = null;
          for (;;) {
            let r: { created: number; updated: number; processed: number; total: number; scroll_id: string | null; has_more: boolean };
            try {
              r = await apiFetch("/api/ml/listings", {
                method: "POST",
                body: JSON.stringify({ ml_user_id: conta.ml_user_id, status, scroll_id: scroll }),
              });
            } catch (e) {
              if (status === "active") throw e;
              break; // pausados / em revisão são extras: se falhar, segue com o resto
            }
            criados += r.created;
            atualizados += r.updated;
            lidos += r.processed;
            scroll = r.scroll_id;
            setProgresso(`${conta.nickname ?? conta.ml_user_id} (${status}): ${lidos} anúncios lidos…`);
            atualizarBarra(`${conta.nickname ?? conta.ml_user_id} (${status}): ${lidos} anúncios lidos`, status === "active" && r.total ? (lidos / r.total) * 100 : 95);
            if (!r.has_more) break;
          }
        }
      }
      setAviso(`${criados} anúncios novos e ${atualizados} atualizados. Anúncios com SKU igual ao de um produto do armazém já vieram ligados a ele.`);
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(false);
      fecharBarra();
      setProgresso("");
    }
  }

  /* ---------- Edição ---------- */
  async function salvar(l: Listing, alteracao: Partial<Listing>) {
    setErro("");
    const { error } = await supabase.from("listings").update(alteracao).eq("id", l.id);
    if (error) {
      setErro(error.message);
      return;
    }
    setAnuncios((lista) => lista.map((x) => (x.id === l.id ? { ...x, ...alteracao } : x)));
  }

  const numeroOuNulo = (v: string): number | null => (v.trim() === "" ? null : num(v));

  /* ---------- Preço automático ---------- */
  async function calcular(ids: string[], aplicar: boolean) {
    setErro("");
    setAviso("");
    setTrabalhando(true);
    setResultados([]);
    iniciarBarra("Reajustando preços…");
    try {
      const todos: Resultado[] = [];
      for (let i = 0; i < ids.length; i += 10) {
        atualizarBarra(`Reajustando preços… ${Math.min(i, ids.length)} de ${ids.length}`, (i / ids.length) * 100);
        const r = await apiFetch<{ results: Resultado[] }>("/api/ml/reprice", {
          method: "POST",
          body: JSON.stringify({ listing_ids: ids.slice(i, i + 10), apply: aplicar }),
        });
        todos.push(...r.results);
      }
      setResultados(todos);
      if (aplicar) await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setTrabalhando(false);
      fecharBarra();
    }
  }

  function aplicarUm(l: Listing) {
    if (!confirm(`Alterar o preço de "${l.title}" no Mercado Livre para atingir a margem de ${campo(Number(l.target_margin))}%?`)) return;
    calcular([l.id], true);
  }

  function rodarAutomaticos() {
    const ids = anuncios.filter((l) => l.auto_price).map((l) => l.id);
    if (ids.length === 0) {
      setErro("Nenhum anúncio com preço automático ligado.");
      return;
    }
    if (!confirm(`Reajustar agora o preço de ${ids.length} anúncio(s) no Mercado Livre?`)) return;
    calcular(ids, true);
  }

  const totalAuto = anuncios.filter((l) => l.auto_price).length;

  return (
    <div className="space-y-5">
      {modalImp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setModalImp(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold">{modalImp.acao === "vincular" ? "Vincular por SKU" : "Importar anúncios"}</h3>
            <p className="mt-1 text-sm text-slate-600">{modalImp.acao === "vincular" ? "Escolha o marketplace e as lojas. Liga cada anúncio sem produto ao produto do armazém com o mesmo SKU; não altera nada no marketplace." : "Escolha o marketplace e as lojas. A importação só lê os anúncios, não altera nada no marketplace."}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {([["mercado_livre", "Mercado Livre"], ["tiktok_shop", "TikTok Shop"], ["shopee", "Shopee"]] as const).map(([id, nome]) => (
                <button key={id} type="button" className={modalImp.mp === id ? "btn" : "btn-ghost"} onClick={() => setModalImp({ ...modalImp, mp: id, sel: opcoesImp(id).map((o) => o.id) })}>{nome}</button>
              ))}
            </div>
            <div className="mt-3 space-y-1 text-sm">
              {opcoesImp(modalImp.mp).length === 0 ? (
                <p className="text-slate-500">Nenhuma loja conectada neste marketplace. Conecte em Integrações.</p>
              ) : (
                <>
                  <label className="flex items-center gap-2 font-medium">
                    <input type="checkbox" checked={modalImp.sel.length === opcoesImp(modalImp.mp).length} onChange={(e) => setModalImp({ ...modalImp, sel: e.target.checked ? opcoesImp(modalImp.mp).map((o) => o.id) : [] })} />
                    Todas as lojas
                  </label>
                  {opcoesImp(modalImp.mp).map((o) => (
                    <label key={o.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={modalImp.sel.includes(o.id)} onChange={(e) => setModalImp({ ...modalImp, sel: e.target.checked ? [...modalImp.sel, o.id] : modalImp.sel.filter((x) => x !== o.id) })} />
                      {o.nome}
                    </label>
                  ))}
                </>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setModalImp(null)}>Cancelar</button>
              <button type="button" className="btn" disabled={modalImp.sel.length === 0} onClick={confirmarImportar}>{modalImp.acao === "vincular" ? "Vincular" : "Importar"} ({modalImp.sel.length})</button>
            </div>
          </div>
        </div>
      )}
      {barra && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-600">
            <span>{barra.texto}</span>
            <span className="font-mono">{Math.round(barra.pct)}%{realRef.current ? "" : " (estimativa)"}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${barra.pct}%` }} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Anúncios Marketplace</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Ligue cada anúncio a um produto do armazém e a um CNPJ. Com o preço automático ligado, o sistema ajusta o preço todos os dias para manter a margem que você definiu.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost" onClick={() => abrirModal("vincular")} disabled={trabalhando || importando} title="Liga cada anúncio sem produto ao produto do armazém que tem exatamente o mesmo SKU">
            Vincular por SKU
          </button>
          {mpAtivo === "mercado_livre" && (
            <button className="btn-ghost" onClick={puxarFrete} disabled={trabalhando || importando}>
              Puxar frete do Mercado Livre
            </button>
          )}
          <button className="btn-ghost" onClick={rodarAutomaticos} disabled={trabalhando || importando}>
            Rodar preço automático ({totalAuto})
          </button>
          <button className="btn" onClick={abrirImportar} disabled={importando}>
            {importando ? "Importando…" : "Importar anúncios do Marketplace"}
          </button>
        </div>
      </div>

      {empresas.length === 0 && (
        <p className="rounded-md border border-gold/40 bg-goldlight/20 p-3 text-sm text-slate-800">
          Nenhum CNPJ cadastrado: o lucro está sendo calculado sem impostos. Cadastre em Configurações.
        </p>
      )}
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      {aviso && <p className="text-sm text-emerald-800">{aviso}</p>}

      {resultados.length > 0 && (
        <div className="card space-y-2 p-0">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <h2 className="font-mono text-xs uppercase tracking-wider text-slate-500">Resultado</h2>
            <button className="text-xs text-slate-500 hover:text-slate-900" onClick={() => setResultados([])}>Fechar</button>
          </div>
          <ul className="max-h-60 divide-y divide-slate-100 overflow-auto">
            {resultados.map((r) => (
              <li key={r.listing_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                <span
                  className={`badge ${
                    r.status === "aplicado" ? "bg-emerald-100 text-emerald-800" : r.status === "erro" ? "bg-red-100 text-red-800" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {ROTULO[r.status]}
                </span>
                <span className="max-w-[360px] truncate" title={r.title}>{r.title}</span>
                {r.new_price != null && r.new_price !== r.old_price && (
                  <span className="font-mono text-xs">{brl(r.old_price)} → {brl(r.new_price)}</span>
                )}
                {r.motivo && <span className="text-xs text-slate-500">{r.motivo}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {abasMp.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => { setMpAtivo(m.id); setMapa("todos"); }}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition-colors ${
              mpAtivo === m.id ? "bg-brand text-white" : "bg-white text-slate-600 shadow-soft hover:bg-brand-light"
            }`}
          >
            {m.nome}
            <span className={`ml-2 text-xs ${mpAtivo === m.id ? "text-white/70" : "text-slate-400"}`}>{m.total}</span>
          </button>
        ))}
      </div>

      <div className="flex gap-6 border-b border-slate-200">
        {([
          ["todos", "Todos", doMp.length],
          ["nao", "Não mapeado", doMp.length - qtdMapeado],
          ["sim", "Mapeado", qtdMapeado],
        ] as const).map(([id, nome, qtd]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMapa(id)}
            className={`-mb-px border-b-2 px-1 pb-3 text-sm ${mapa === id ? "border-brand font-semibold text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {nome} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${id === "nao" && qtd > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>{qtd}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-80" placeholder="Buscar por título, SKU, família ou código MLB (vírgula separa várias)" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} /> Agrupar por família</label>
          {familia && <button type="button" className="text-sm font-medium text-brand hover:underline" onClick={() => setFamilia(null)}>Sair da família</button>}
          <select className="input w-52" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
            <option value="todos">Todos os anúncios</option>
            <option value="sem_produto">Sem produto ligado</option>
            <option value="auto">Com preço automático</option>
            <option value="margem_baixa">Abaixo da margem desejada</option>
          </select>
        </div>
        <span className="font-mono text-xs text-slate-500">{linhas.length} de {doMp.length} anúncios</span>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">Anúncio</th>
              <th className="th">Produto do armazém</th>
              <th className="th">CNPJ</th>
              <th className="th">Un.</th>
              <th className="th">Preço</th>
              <th className="th" title="Menor preço por unidade em que o anúncio vendeu nos últimos 30 dias (pedidos importados)">Menor 30 dias</th>
              <th className="th">Custo</th>
              <th className="th">Taxa</th>
              <th className="th">Frete</th>
              <th className="th">Imposto</th>
              <th className="th">Lucro</th>
              <th className="th">Margem</th>
              <th className="th">Meta %</th>
              <th className="th">Mín.</th>
              <th className="th">Máx.</th>
              <th className="th">Sugerido</th>
              <th className="th">Auto</th>
              <th className="th"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.length === 0 && (
              <tr>
                <td className="td text-slate-500" colSpan={18}>
                  {doMp.length === 0
                    ? mpAtivo === "mercado_livre"
                      ? "Nenhum anúncio ainda. Conecte o Mercado Livre e clique em “Importar do Mercado Livre”."
                      : `Nenhum anúncio de ${nomeMpAtivo} ainda. A integração será ligada quando houver acesso à API.`
                    : "Nenhum anúncio neste filtro."}
                  {busca.trim() !== "" && mpAtivo === "mercado_livre" && (
                    <div className="mt-2 space-y-1">
                      <button type="button" className="btn" onClick={procurarNoML} disabled={procurando}>
                        {procurando ? "Procurando no Mercado Livre…" : "Procurar direto no Mercado Livre e importar"}
                      </button>
                      <p className="text-xs">Procura por MLB, SKU, family ID ou código de User Product e traz os anúncios (e os da mesma família) para o sistema.</p>
                    </div>
                  )}
                </td>
              </tr>
            )}
            {linhas.slice(0, qtd).map(({ l, a }) => (
              <tr key={l.id} className="align-middle">
                <td className="td max-w-[280px]">
                  <div className="flex items-center gap-2">
                    {l.thumbnail && (
                      <img src={l.thumbnail.replace("http://", "https://")} alt="" className="h-9 w-9 shrink-0 rounded border border-slate-200 object-cover" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate" title={l.title}>
                        {l.permalink ? (
                          <a href={l.permalink} target="_blank" rel="noreferrer" className="hover:underline">{l.title}</a>
                        ) : (
                          l.title
                        )}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-1 font-mono text-[11px] text-slate-500">
                        {l.external_id}
                        {l.sku ? ` · SKU ${l.sku}` : ""}
                        {l.family_id && (
                          <button type="button" className="ml-1 rounded bg-brand-light px-1.5 py-0.5 font-sans text-[10px] font-semibold text-brand hover:underline" title={`Família: ${l.family_name ?? l.family_id}. Clique para ver só esta família`} onClick={() => setFamilia(familia === l.family_id ? null : l.family_id ?? null)}>
                            família · {contaFamilia.get(l.family_id) ?? 1}
                          </button>
                        )}
                        {l.ml_user_id && contas.length > 1 ? ` · ${contas.find((c) => c.ml_user_id === l.ml_user_id)?.nickname ?? l.ml_user_id}` : ""}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="td">
                  <SeletorProduto produtos={produtos} valor={l.product_id} onChange={(id) => salvar(l, { product_id: id })} />
                </td>
                <td className="td">
                  <select className="input w-36 py-1" value={l.company_id ?? ""} onChange={(e) => salvar(l, { company_id: e.target.value || null })}>
                    <option value="">{empresaPadrao ? `Padrão (${empresaPadrao.name})` : "Sem CNPJ"}</option>
                    {empresas.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </td>
                <td className="td">
                  <input
                    key={`u${l.id}${l.units}`}
                    className="input w-14 py-1"
                    inputMode="numeric"
                    defaultValue={String(l.units)}
                    title="Unidades do armazém em cada venda (kits)"
                    onBlur={(e) => {
                      const v = Math.max(1, Math.round(num(e.target.value)) || 1);
                      if (v !== Number(l.units)) salvar(l, { units: v });
                    }}
                  />
                </td>
                <td className="td font-medium">{brl(l.price)}</td>
                <td className="td whitespace-nowrap">
                  {menor30[l.id] ? (
                    <span
                      title={`Menor preço vendido em ${new Date(menor30[l.id].quando).toLocaleDateString("pt-BR")} · ${menor30[l.id].vendas} ${menor30[l.id].vendas === 1 ? "venda" : "vendas"} em 30 dias`}
                      className={menor30[l.id].preco < Number(l.price) - 0.009 ? "font-medium text-amber-700" : "text-slate-700"}
                    >
                      {brl(menor30[l.id].preco)}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">sem venda</span>
                  )}
                </td>
                <td className="td text-slate-700">{a ? brl(a.custo) : "—"}</td>
                <td
                  className="td text-slate-700"
                  title={a ? `${pct(a.taxaPct)} do preço + ${brl(a.taxaFixo)} fixo${a.taxaDoML ? " (taxa do Mercado Livre)" : " (taxa padrão: ainda não puxada do Mercado Livre)"}` : ""}
                >
                  {a ? brl(a.taxa) : "—"}
                  {a && <div className={`font-mono text-[10px] ${a.taxaDoML ? "text-emerald-700" : "text-amber-700"}`}>{pct(a.taxaPct)} + {brl(a.taxaFixo)}{a.taxaDoML ? "" : " · padrão"}</div>}
                </td>
                <td className="td">
                  <input
                    key={`f${l.id}${l.shipping_cost}`}
                    className="input w-20 py-1"
                    inputMode="decimal"
                    defaultValue={campo(Number(l.shipping_cost))}
                    title={l.shipping_source === "ml" ? "Frete puxado do Mercado Livre (média do frete real das últimas vendas)" : "Frete médio que você paga por venda"}
                    onBlur={(e) => {
                      const v = num(e.target.value);
                      if (v !== Number(l.shipping_cost)) salvar(l, { shipping_cost: v, shipping_source: "manual" });
                    }}
                  />
                  {l.shipping_source === "ml" && <div className="mt-0.5 font-mono text-[10px] text-emerald-700">ML</div>}
                </td>
                <td className="td text-slate-700">{a ? brl(a.imposto) : "—"}</td>
                <td className={`td font-medium ${a && a.lucro < 0 ? "text-red-700" : "text-emerald-800"}`}>{a ? brl(a.lucro) : "—"}</td>
                <td className={`td ${a && a.margem < Number(l.target_margin) ? "text-red-700" : ""}`}>{a ? pct(a.margem) : "—"}</td>
                <td className="td">
                  <input
                    key={`m${l.id}${l.target_margin}`}
                    className="input w-16 py-1"
                    inputMode="decimal"
                    defaultValue={campo(Number(l.target_margin))}
                    onBlur={(e) => {
                      const v = num(e.target.value);
                      if (v !== Number(l.target_margin)) salvar(l, { target_margin: v });
                    }}
                  />
                </td>
                <td className="td">
                  <input
                    key={`n${l.id}${l.min_price}`}
                    className="input w-20 py-1"
                    inputMode="decimal"
                    defaultValue={l.min_price != null ? campo(Number(l.min_price)) : ""}
                    placeholder="—"
                    onBlur={(e) => {
                      const v = numeroOuNulo(e.target.value);
                      if (v !== (l.min_price == null ? null : Number(l.min_price))) salvar(l, { min_price: v });
                    }}
                  />
                </td>
                <td className="td">
                  <input
                    key={`x${l.id}${l.max_price}`}
                    className="input w-20 py-1"
                    inputMode="decimal"
                    defaultValue={l.max_price != null ? campo(Number(l.max_price)) : ""}
                    placeholder="—"
                    onBlur={(e) => {
                      const v = numeroOuNulo(e.target.value);
                      if (v !== (l.max_price == null ? null : Number(l.max_price))) salvar(l, { max_price: v });
                    }}
                  />
                </td>
                <td className="td">
                  {a ? (
                    a.sugerido != null ? (
                      <span className={Math.abs(a.sugerido - Number(l.price)) < 0.01 ? "text-slate-500" : "font-medium"}>{brl(a.sugerido)}</span>
                    ) : (
                      <span className="text-xs text-red-700" title="A margem desejada é impossível com as taxas e impostos atuais">impossível</span>
                    )
                  ) : (
                    "—"
                  )}
                </td>
                <td className="td">
                  <input
                    type="checkbox"
                    checked={l.auto_price}
                    disabled={!l.product_id}
                    title={l.product_id ? "Reajustar o preço automaticamente todo dia" : "Ligue um produto do armazém primeiro"}
                    onChange={(e) => salvar(l, { auto_price: e.target.checked })}
                  />
                </td>
                <td className="td">
                  <button className="btn-ghost px-2 py-1 text-xs" disabled={trabalhando || !l.product_id} onClick={() => aplicarUm(l)}>
                    Aplicar no ML
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {qtd < linhas.length && (
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-ghost" onClick={() => setQtd((n) => n + 50)}>Mostrar mais 50 ({linhas.length - qtd} restantes)</button>
          <span className="text-xs text-slate-500">Mostrando {qtd} de {linhas.length}. Use a busca para achar um anúncio direto.</span>
        </div>
      )}

      <ul className="max-w-3xl list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>Margem = lucro líquido (depois de custo, taxa do marketplace, frete e impostos do CNPJ) dividido pelo preço de venda.</li>
        <li>“Sugerido” é uma estimativa. Ao aplicar, o sistema consulta a taxa real do Mercado Livre para o novo preço e respeita Mín., Máx. e uma variação de no máximo 20% por rodada.</li>
        <li>Para alterar preços, a aplicação no DevCenter precisa ter permissão de leitura e escrita em “Publicação e sincronização”.</li>
      </ul>
    </div>
  );
}
