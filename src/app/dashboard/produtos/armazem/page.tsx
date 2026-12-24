"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { lojaAtual } from "@/lib/loja";
import { Company, CustoProduto, Product, brl, campo, formatarCnpj, mensagemErro, num } from "@/lib/types";
import { LinhaProduto, baixarModelo, exportarProdutos, lerPlanilha } from "@/lib/planilha";
import { analisarAnuncio } from "@/lib/anuncio";
import { pesoCubicoKg, pesoFaturavelKg, medidasDoProduto } from "@/lib/frete-ml";
import type { ContaML, Listing } from "@/lib/types";

// Etiqueta de cada marketplace no balão dos anúncios
const MARKETPLACES: Record<string, { nome: string; cls: string }> = {
  mercado_livre: { nome: "Mercado Livre", cls: "bg-[#FFE600] text-[#333]" },
  shopee: { nome: "Shopee", cls: "bg-[#EE4D2D] text-white" },
  tiktok: { nome: "TikTok Shop", cls: "bg-[#111] text-white" },
};
import GerarKits from "@/components/GerarKits";
import PainelProduto from "@/components/PainelProduto";
import PainelFamilia from "@/components/PainelFamilia";
import { CAMPOS_FAMILIA, alteracaoFamilia, valorFamilia, valoresDaFamilia, vazioFamilia } from "@/lib/familia";

type Painel = null | "manual" | "excel";
type Componente = { id: string; kit_id: string; component_id: string; quantity: number };
// Situação do anúncio como vem do marketplace, em português (o que não estiver aqui não aparece)
const STATUS_ANUNCIO: Record<string, string> = {
  active: "ativo",
  paused: "pausado",
  closed: "encerrado",
  inactive: "inativo",
  under_review: "em revisão",
  banned: "bloqueado",
};

const formVazio = { sku: "", nome: "", custo: "", ean: "", ncm: "", peso: "", comp: "", larg: "", alt: "", estoque: "", company: "", tipo: "unico", cores: "", tamanhos: "", kitDeGrupo: "", kitGrupo: "", kitN: "2", kitPrefixo: "" };

export default function ArmazemPage() {
  const [produtos, setProdutos] = useState<Product[]>([]);
  const [empresas, setEmpresas] = useState<Company[]>([]);
  // Créditos de imposto só fazem sentido para empresa no Lucro Real; com todas no Simples a coluna some.
  const mostraCreditos = empresas.some((e) => e.regime === "lucro_real");
  const [anuncios, setAnuncios] = useState<Record<string, number>>({});
  const [anunciosDoProduto, setAnunciosDoProduto] = useState<Record<string, Listing[]>>({});
  const [busca, setBusca] = useState("");
  const [nomesContas, setNomesContas] = useState<Record<string, string>>({});
  const [mapaMp, setMapaMp] = useState<Record<string, Record<string, number>>>({});
  const [statusMap, setStatusMap] = useState<"todos" | "sim" | "nao">("todos");
  const [mpFiltro, setMpFiltro] = useState<string>("todos");
  const [aba, setAba] = useState<"todos" | "unico" | "kit" | "familias">("todos");
  // Família (coluna grupo): junta as variantes de um mesmo modelo (cores, tamanhos)
  const [familiaAberta, setFamiliaAberta] = useState(false);
  const [familiaMassa, setFamiliaMassa] = useState("");
  // Família aberta no painel (pai e filhos)
  const [familiaPainel, setFamiliaPainel] = useState<string | null>(null);
  const [campoBusca, setCampoBusca] = useState<"tudo" | "sku" | "nome" | "ean">("tudo");
  const [estoqueFiltro, setEstoqueFiltro] = useState<"todos" | "com" | "sem">("todos");
  const [grupoFiltro, setGrupoFiltro] = useState<string | null>(null);
  const [custoFiltro, setCustoFiltro] = useState<"todos" | "sem" | "com">("todos");
  // Paginação: quantos produtos por página (lembrado neste navegador) e a página atual (começa em 0)
  const [porPagina, setPorPagina] = useState(50);
  const [pagina, setPagina] = useState(0);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem("armazem.porPagina"));
      if ([25, 50, 100, 200].includes(v)) setPorPagina(v);
    } catch {
      /* navegador sem armazenamento */
    }
  }, []);
  function mudarPorPagina(n: number) {
    setPorPagina(n);
    setPagina(0);
    try {
      localStorage.setItem("armazem.porPagina", String(n));
    } catch {
      /* ignora */
    }
  }
  // Kits: composição (peças + quantidade)
  const [componentes, setComponentes] = useState<Record<string, Componente[]>>({});
  const [kitAberto, setKitAberto] = useState<string | null>(null);
  const [kitBusca, setKitBusca] = useState("");
  const [kitQtd, setKitQtd] = useState("1");
  const [histId, setHistId] = useState<string | null>(null);
  // Produto aberto no painel lateral de detalhes
  const [produtoAberto, setProdutoAberto] = useState<string | null>(null);
  const [hist, setHist] = useState<CustoProduto[]>([]);
  const [histCusto, setHistCusto] = useState("");
  const [histData, setHistData] = useState("");
  const [painel, setPainel] = useState<Painel>(null);
  // Edição de custo em massa
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [massaAberta, setMassaAberta] = useState(false);
  const [massaModo, setMassaModo] = useState<"valor" | "percentual">("valor");
  const [massaValor, setMassaValor] = useState("");
  const [massaData, setMassaData] = useState("");
  const [massaBusy, setMassaBusy] = useState(false);
  const [promoAberta, setPromoAberta] = useState(false);
  const [pesoAberto, setPesoAberto] = useState(false);
  const [pesoMassa, setPesoMassa] = useState({ peso: "", comp: "", larg: "", alt: "" });
  const [promoAuto, setPromoAuto] = useState<"manter" | "ligar" | "desligar">("ligar");
  const [promoMargemModo, setPromoMargemModo] = useState<"manter" | "definir" | "padrao">("definir");
  const [promoMargem, setPromoMargem] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [form, setForm] = useState(formVazio);

  // Importação por planilha
  const [linhas, setLinhas] = useState<LinhaProduto[]>([]);
  const [errosPlanilha, setErrosPlanilha] = useState<string[]>([]);
  const [arquivo, setArquivo] = useState("");
  const [importando, setImportando] = useState(false);
  const entrada = useRef<HTMLInputElement | null>(null);

  const carregar = useCallback(async () => {
    // O banco devolve no máximo 1000 linhas por consulta: busca em blocos.
    const todosProdutos: Product[] = [];
    let erroProdutos = "";
    for (let i = 0; i < 50000; i += 1000) {
      const r = await supabase.from("products").select("*").order("name").order("id").range(i, i + 999);
      if (r.error) {
        erroProdutos = r.error.message;
        break;
      }
      todosProdutos.push(...((r.data ?? []) as Product[]));
      if ((r.data ?? []).length < 1000) break;
    }
    const ligacoes: Listing[] = [];
    for (let i = 0; i < 50000; i += 1000) {
      const r = await supabase.from("listings").select("id, product_id, marketplace_id, external_id, title, price, units, shipping_cost, fee_percent, fee_fixed, company_id, target_margin, thumbnail, permalink, ml_user_id").order("id").range(i, i + 999);
      if (r.error) break;
      ligacoes.push(...((r.data ?? []) as unknown as Listing[]));
      if ((r.data ?? []).length < 1000) break;
    }
    const c = await supabase.from("companies").select("*").order("created_at");
    const comp = await supabase.from("product_components").select("id, kit_id, component_id, quantity");
    const porKit: Record<string, Componente[]> = {};
    ((comp.error ? [] : comp.data ?? []) as Componente[]).forEach((x) => {
      (porKit[x.kit_id] = porKit[x.kit_id] ?? []).push({ ...x, quantity: Number(x.quantity) });
    });
    setComponentes(porKit);
    if (erroProdutos) setErro(erroProdutos);
    setProdutos(todosProdutos);
    setEmpresas((c.data ?? []) as Company[]);
    const cont: Record<string, number> = {};
    const porMp: Record<string, Record<string, number>> = {};
    const listas: Record<string, Listing[]> = {};
    ligacoes.forEach((x) => {
      if (!x.product_id) return;
      (listas[x.product_id] = listas[x.product_id] ?? []).push(x);
      cont[x.product_id] = (cont[x.product_id] || 0) + 1;
      porMp[x.product_id] = porMp[x.product_id] ?? {};
      porMp[x.product_id][x.marketplace_id] = (porMp[x.product_id][x.marketplace_id] || 0) + 1;
    });
    setAnuncios(cont);
    setAnunciosDoProduto(listas);
    setMapaMp(porMp);
    // Nome de cada conta, por marketplace: chave "<marketplace>:<id da conta>"
    type LojaShop = { shop_id: string | number; shop_name?: string | null; store_name?: string | null };
    const [ml, sh, tt] = await Promise.allSettled([
      apiFetch<{ accounts: ContaML[] }>("/api/ml/accounts"),
      apiFetch<{ accounts: LojaShop[] }>("/api/shopee/accounts"),
      apiFetch<{ accounts: LojaShop[] }>("/api/tiktok/accounts"),
    ]);
    const nomes: Record<string, string> = {};
    if (ml.status === "fulfilled") ml.value.accounts.forEach((a) => (nomes[`mercado_livre:${a.ml_user_id}`] = a.store_name || a.nickname || String(a.ml_user_id)));
    if (sh.status === "fulfilled") sh.value.accounts.forEach((a) => (nomes[`shopee:${a.shop_id}`] = a.store_name || a.shop_name || String(a.shop_id)));
    if (tt.status === "fulfilled") tt.value.accounts.forEach((a) => (nomes[`tiktok:${a.shop_id}`] = a.store_name || a.shop_name || String(a.shop_id)));
    setNomesContas(nomes);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Mapeado = o produto tem pelo menos um anúncio ligado (no marketplace escolhido, ou em qualquer um).
  // Escolher um marketplace sem escolher o status mostra os mapeados nele.
  const mapeadoEm = useCallback(
    (id: string, mp: string) => (mp === "todos" ? (anuncios[id] ?? 0) > 0 : (mapaMp[id]?.[mp] ?? 0) > 0),
    [anuncios, mapaMp]
  );
  const statusEfetivo = statusMap === "todos" && mpFiltro !== "todos" ? "sim" : statusMap;
  // "multi" (o antigo multi-variantes) conta como único: as variantes agora ficam juntas na família
  const tipoDe = (p: Product): "unico" | "kit" => (p.tipo === "kit" ? "kit" : "unico");

  // Filtros (acima das abas). Pesquisa: vírgula separa entradas (uma OU outra); dentro de cada entrada, as palavras
  // precisam aparecer TODAS ("polo camisa g"). Palavras curtas (até 3 letras, como P, M, G, GG, 42) contam como
  // palavra exata, para "G" não pegar "GG" nem "Gola".
  const filtrados = useMemo(() => {
    const termos = busca
      .split(/[,\n]/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .map((t) => t.split(/\s+/).filter(Boolean));
    const escapar = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const contem = (texto: string, palavra: string) =>
      palavra.length <= 3 ? new RegExp(`(^|[^0-9a-zà-ÿ])${escapar(palavra)}($|[^0-9a-zà-ÿ])`, "i").test(texto) : texto.includes(palavra);
    return produtos.filter((p) => {
      if (statusEfetivo === "sim" && !mapeadoEm(p.id, mpFiltro)) return false;
      if (statusEfetivo === "nao" && mapeadoEm(p.id, mpFiltro)) return false;
      if (estoqueFiltro === "com" && !(Number(p.stock_qty) > 0)) return false;
      if (estoqueFiltro === "sem" && Number(p.stock_qty) > 0) return false;
      if (grupoFiltro && p.grupo !== grupoFiltro) return false;
      if (custoFiltro === "sem" && Number(p.cost_price) > 0) return false;
      if (custoFiltro === "com" && !(Number(p.cost_price) > 0)) return false;
      if (termos.length === 0) return true;
      const nome = `${p.name} ${p.grupo ?? ""}`.toLowerCase();
      const sku = (p.sku ?? "").toLowerCase();
      const ean = p.ean ?? "";
      const alvo = campoBusca === "sku" ? sku : campoBusca === "nome" ? nome : campoBusca === "ean" ? ean : `${nome} ${sku} ${ean}`;
      return termos.some((palavras) => palavras.every((w) => contem(alvo, w)));
    });
  }, [produtos, busca, campoBusca, statusEfetivo, mpFiltro, estoqueFiltro, custoFiltro, grupoFiltro, mapeadoEm]);

  const contagem = useMemo(
    () => ({
      todos: filtrados.length,
      unico: filtrados.filter((p) => tipoDe(p) === "unico").length,
      familias: new Set(filtrados.map((p) => p.grupo).filter(Boolean)).size,
      kit: filtrados.filter((p) => tipoDe(p) === "kit").length,
    }),
    [filtrados]
  );
  const visiveis = useMemo(() => (aba === "todos" || aba === "familias" ? filtrados : filtrados.filter((p) => tipoDe(p) === aba)), [filtrados, aba]);
  useEffect(() => setPagina(0), [busca, campoBusca, statusMap, mpFiltro, estoqueFiltro, custoFiltro, grupoFiltro, aba]);
  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas - 1); // se a lista encolher (excluir, filtrar), não fica numa página vazia
  const daPagina = useMemo(() => visiveis.slice(paginaAtual * porPagina, (paginaAtual + 1) * porPagina), [visiveis, paginaAtual, porPagina]);
  const controlesPagina = (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-2 text-slate-600">
        Por página
        <select className="input w-20 py-1" value={porPagina} onChange={(e) => mudarPorPagina(Number(e.target.value))}>
          {[25, 50, 100, 200].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-1">
        <button className="btn-ghost px-2 py-1" disabled={paginaAtual === 0} onClick={() => setPagina(0)} aria-label="Primeira página">«</button>
        <button className="btn-ghost px-2 py-1" disabled={paginaAtual === 0} onClick={() => setPagina(paginaAtual - 1)} aria-label="Página anterior">‹</button>
        <span className="px-2 font-mono text-xs text-slate-600">Página {paginaAtual + 1} de {totalPaginas}</span>
        <button className="btn-ghost px-2 py-1" disabled={paginaAtual >= totalPaginas - 1} onClick={() => setPagina(paginaAtual + 1)} aria-label="Próxima página">›</button>
        <button className="btn-ghost px-2 py-1" disabled={paginaAtual >= totalPaginas - 1} onClick={() => setPagina(totalPaginas - 1)} aria-label="Última página">»</button>
      </div>
      <span className="font-mono text-xs text-slate-500">
        {visiveis.length === 0 ? "0" : `${paginaAtual * porPagina + 1}–${Math.min(visiveis.length, (paginaAtual + 1) * porPagina)}`} de {visiveis.length}
      </span>
    </div>
  );
  const grupos = useMemo(() => {
    const m = new Map<string, number>();
    produtos.forEach((p) => p.grupo && tipoDe(p) !== "kit" && m.set(p.grupo, (m.get(p.grupo) ?? 0) + 1));
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [produtos]);
  const semCustoQtd = useMemo(() => produtos.filter((p) => !(Number(p.cost_price) > 0)).length, [produtos]);
  const prodPorId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);

  // Composição do kit
  const custoDoKit = (kitId: string) => (componentes[kitId] ?? []).reduce((t, c) => t + c.quantity * Number(prodPorId.get(c.component_id)?.cost_price ?? 0), 0);
  async function adicionarPeca(kit: Product, peca: Product) {
    setErro("");
    const q = Math.max(num(kitQtd) || 1, 0.001);
    const { error } = await supabase.from("product_components").upsert({ store_id: kit.store_id, kit_id: kit.id, component_id: peca.id, quantity: q }, { onConflict: "kit_id,component_id" });
    if (error) return setErro(error.message.includes("product_components") ? "Falta rodar o SQL dos kits no Supabase (veja a mensagem do assistente)." : error.message);
    setKitBusca("");
    setKitQtd("1");
    await carregar();
  }
  async function mudarQtdPeca(c: Componente, valor: string) {
    const q = num(valor);
    if (!(q > 0) || q === c.quantity) return;
    const { error } = await supabase.from("product_components").update({ quantity: q }).eq("id", c.id);
    if (error) setErro(error.message);
    else carregar();
  }
  async function removerPeca(c: Componente) {
    const { error } = await supabase.from("product_components").delete().eq("id", c.id);
    if (error) setErro(error.message);
    else carregar();
  }
  const filtrando = busca.trim() !== "" || statusMap !== "todos" || mpFiltro !== "todos" || estoqueFiltro !== "todos" || custoFiltro !== "todos" || !!grupoFiltro;

  const selVisiveis = useMemo(() => visiveis.filter((p) => sel.has(p.id)), [visiveis, sel]);
  // Famílias pelos filtros da busca (nome e produtos) e todos os nomes, para sugerir ao colocar produtos numa família
  const familiasVisiveis = useMemo(() => {
    const m = new Map<string, Product[]>();
    filtrados.forEach((p) => {
      if (!p.grupo) return;
      const l = m.get(p.grupo);
      if (l) l.push(p);
      else m.set(p.grupo, [p]);
    });
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [filtrados]);
  const nomesFamilias = useMemo(
    () => Array.from(new Set(produtos.map((p) => p.grupo).filter((g): g is string => !!g))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [produtos],
  );
  const todosMarcados = visiveis.length > 0 && selVisiveis.length === visiveis.length;
  const hojeISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  function alternar(id: string) {
    setSel((a) => {
      const n = new Set(a);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function marcarTodos() {
    setSel((a) => {
      const n = new Set(a);
      if (todosMarcados) visiveis.forEach((p) => n.delete(p.id));
      else visiveis.forEach((p) => n.add(p.id));
      return n;
    });
  }

  // Aplica o novo custo aos selecionados. Sempre grava no histórico com a data escolhida (padrão: hoje).
  async function aplicarMassa() {
    setErro("");
    setAviso("");
    const v = num(massaValor);
    if (massaValor.trim() === "" || (massaModo === "valor" && !(v >= 0)) || (massaModo === "percentual" && !Number.isFinite(v))) {
      setErro("Informe o novo custo (ou o percentual).");
      return;
    }
    const data = massaData || hojeISO();
    const ehHoje = data >= hojeISO();
    const alvo = selVisiveis.length > 0 ? selVisiveis : produtos.filter((p) => sel.has(p.id));
    if (alvo.length === 0) return;
    const novoDe = (p: Product) => {
      const n = massaModo === "valor" ? v : Number(p.cost_price) * (1 + v / 100);
      return Math.max(0, Math.round(n * 100) / 100);
    };
    const lista = alvo.filter((p) => novoDe(p) !== Number(p.cost_price) || !ehHoje);
    if (lista.length === 0) {
      setAviso("Nenhum produto mudou de custo.");
      return;
    }
    const quando = ehHoje ? "hoje" : `a partir de ${data.split("-").reverse().join("/")}`;
    if (!confirm(`Alterar o custo de ${lista.length} produto(s), valendo ${quando}? O custo anterior fica salvo no histórico.`)) return;
    setMassaBusy(true);
    let feitos = 0;
    let falhas = 0;
    try {
      // Data passada: descobre quais produtos já têm custo registrado depois dela (esses não mudam o custo atual).
      const comCustoPosterior = new Set<string>();
      const validFrom = new Date(`${data}T00:00:00-03:00`).toISOString();
      if (!ehHoje) {
        for (let i = 0; i < lista.length; i += 150) {
          const ids = lista.slice(i, i + 150).map((p) => p.id);
          const r = await supabase.from("product_costs").select("product_id").in("product_id", ids).gt("valid_from", validFrom);
          (r.data ?? []).forEach((x: { product_id: string }) => comCustoPosterior.add(x.product_id));
        }
      }
      for (let i = 0; i < lista.length; i += 10) {
        await Promise.all(
          lista.slice(i, i + 10).map(async (p) => {
            const novo = novoDe(p);
            if (ehHoje) {
              // O gatilho do banco grava a linha do histórico com a data/hora de agora.
              const r = await supabase.from("products").update({ cost_price: novo, cost_updated_at: new Date().toISOString() }).eq("id", p.id);
              if (r.error) falhas++;
              else feitos++;
              return;
            }
            const h = await supabase.from("product_costs").insert({ store_id: p.store_id, product_id: p.id, cost_price: novo, valid_from: validFrom });
            if (h.error) {
              falhas++;
              return;
            }
            if (!comCustoPosterior.has(p.id)) {
              const r = await supabase.from("products").update({ cost_price: novo, cost_updated_at: new Date().toISOString() }).eq("id", p.id);
              if (r.error) {
                falhas++;
                return;
              }
            }
            feitos++;
          })
        );
      }
    } finally {
      setMassaBusy(false);
    }
    setAviso(`Custo alterado em ${feitos} produto(s)${falhas ? `; ${falhas} falharam` : ""}. Tudo ficou registrado no histórico com a data.`);
    setMassaAberta(false);
    setMassaValor("");
    setMassaData("");
    setSel(new Set());
    carregar();
  }

  const semDigitos = (s: string | null) => String(s ?? "").replace(/\D/g, "");

  async function adicionar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setAviso("");
    const { data } = await supabase.auth.getSession();
    const uid = data.session ? await lojaAtual() : undefined;
    if (!uid) return;
    // Várias variantes de uma vez: modelo + cores + tamanhos
    if (form.tipo === "familia") {
      const modelo = form.nome.trim();
      const base = form.sku.trim().toUpperCase();
      const partes = (t: string) => t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
      const cores = partes(form.cores);
      const tamanhos = partes(form.tamanhos);
      if (!modelo || !base) return setErro("Informe o nome do modelo e o SKU base.");
      if (cores.length === 0 && tamanhos.length === 0) return setErro("Informe pelo menos as cores ou os tamanhos (separados por vírgula).");
      const combos: { cor: string; tam: string }[] = [];
      (cores.length ? cores : [""]).forEach((cor) => (tamanhos.length ? tamanhos : [""]).forEach((tam) => combos.push({ cor, tam })));
      if (combos.length > 300) return setErro(`Seriam ${combos.length} variantes; o máximo por vez é 300.`);
      const existentes = new Set(produtos.map((p) => p.sku));
      const novos = combos
        .map(({ cor, tam }) => ({
          sku: [base, cor, tam].filter(Boolean).join("-").toUpperCase().replace(/\s+/g, ""),
          name: `${modelo} - ${[cor, tam].filter(Boolean).join(" / ")}`,
        }))
        .filter((x) => !existentes.has(x.sku));
      if (novos.length === 0) return setErro("Todas essas variantes já existem.");
      const { error } = await supabase.from("products").insert(
        novos.map((x) => ({
          store_id: uid,
          tipo: "unico",
          grupo: modelo,
          sku: x.sku,
          name: x.name,
          cost_price: num(form.custo),
          ncm: form.ncm.trim() || null,
          peso_kg: form.peso.trim() ? num(form.peso) : null,
          comprimento_cm: form.comp.trim() ? num(form.comp) : null,
          largura_cm: form.larg.trim() ? num(form.larg) : null,
          altura_cm: form.alt.trim() ? num(form.alt) : null,
          stock_qty: num(form.estoque),
          company_id: form.company || null,
          cost_updated_at: new Date().toISOString(),
        }))
      );
      if (error) return setErro(error.message.includes("grupo") ? "Não foi possível salvar a família agora. Tente de novo; se continuar, fale com o suporte." : error.message);
      setForm(formVazio);
      setAviso(`${novos.length} produtos criados na família “${modelo}”${combos.length - novos.length ? ` (${combos.length - novos.length} já existiam)` : ""}.`);
      setAba("todos");
      setGrupoFiltro(modelo);
      await carregar();
      return;
    }
    // Um kit para cada produto de uma família (ex.: “Kit 2 bermudas” de cada cor e tamanho)
    if (form.tipo === "kit" && form.kitDeGrupo === "sim") {
      const n = num(form.kitN) || 0;
      const pecas = produtos.filter((p) => p.grupo === form.kitGrupo && tipoDe(p) !== "kit");
      if (!form.kitGrupo || pecas.length === 0) return setErro("Escolha uma família.");
      if (!(n > 0)) return setErro("Informe quantas peças de cada variante entram no kit.");
      const prefixo = (form.kitPrefixo.trim() || `KIT${n}-`).toUpperCase();
      const existentes = new Set(produtos.map((p) => p.sku));
      const novos = pecas.filter((p) => !existentes.has(prefixo + p.sku));
      if (novos.length === 0) return setErro(`Já existem kits com o prefixo ${prefixo} para todas as variantes.`);
      const grupoKit = `Kit ${n} - ${form.kitGrupo}`;
      const { data: criados, error } = await supabase
        .from("products")
        .insert(
          novos.map((p) => ({
            store_id: uid,
            tipo: "kit",
            grupo: grupoKit,
            sku: prefixo + p.sku,
            name: `Kit ${n} - ${p.name}`,
            cost_price: Number(p.cost_price) * n,
            stock_qty: 0,
            company_id: p.company_id,
            cost_updated_at: new Date().toISOString(),
          }))
        )
        .select("id, sku");
      if (error) return setErro(error.message.includes("grupo") ? "Não foi possível salvar a família agora. Tente de novo; se continuar, fale com o suporte." : error.message);
      const idPorSku = new Map((criados ?? []).map((k) => [k.sku as string, k.id as string]));
      const { error: e2 } = await supabase.from("product_components").insert(
        novos.map((p) => ({ store_id: uid, kit_id: idPorSku.get(prefixo + p.sku) as string, component_id: p.id, quantity: n })).filter((x) => x.kit_id)
      );
      if (e2) return setErro(e2.message.includes("product_components") ? "Falta rodar o SQL dos kits no Supabase." : e2.message);
      setForm(formVazio);
      setAviso(`${novos.length} kits criados (${n} peça(s) de cada produto da família “${form.kitGrupo}”). O custo de cada kit é a soma das peças e acompanha o custo da variante.`);
      setAba("kit");
      setGrupoFiltro(grupoKit);
      await carregar();
      return;
    }
    const sku = form.sku.trim();
    if (produtos.some((p) => p.sku === sku)) {
      setErro(`Já existe um produto com o SKU ${sku}.`);
      return;
    }
    const { data: criado, error } = await supabase.from("products").insert({
      store_id: uid,
      tipo: form.tipo,
      sku,
      name: form.nome.trim(),
      cost_price: num(form.custo),
      ean: form.ean.trim() || null,
      ncm: form.ncm.trim() || null,
      peso_kg: form.peso.trim() ? num(form.peso) : null,
      comprimento_cm: form.comp.trim() ? num(form.comp) : null,
      largura_cm: form.larg.trim() ? num(form.larg) : null,
      altura_cm: form.alt.trim() ? num(form.alt) : null,
      stock_qty: num(form.estoque),
      company_id: form.company || null,
      cost_updated_at: new Date().toISOString(),
    }).select("id").single();
    if (error) {
      setErro(error.message);
      return;
    }
    const eraKit = form.tipo === "kit";
    setForm(formVazio);
    setAviso(eraKit ? "Kit cadastrado. Adicione as peças abaixo, em Composição: o custo do kit será a soma delas." : "Produto cadastrado.");
    await carregar();
    if (eraKit && criado) {
      setAba("kit");
      setKitAberto(criado.id as string);
      setKitBusca("");
    }
  }

  async function salvarCampo(p: Product, campoNome: "cost_price" | "stock_qty", valor: string) {
    const v = num(valor);
    if (v === Number(p[campoNome])) return;
    const alteracao: Record<string, number | string> = { [campoNome]: v };
    if (campoNome === "cost_price") alteracao.cost_updated_at = new Date().toISOString();
    const { error } = await supabase.from("products").update(alteracao).eq("id", p.id);
    if (error) {
      setErro(error.message);
      return;
    }
    // Só preenche vendas que ainda estão sem custo; as que já têm custo gravado não mudam.
    carregar();
  }

  async function abrirHistorico(p: Product) {
    if (histId === p.id) {
      setHistId(null);
      return;
    }
    setHistId(p.id);
    setHistCusto("");
    setHistData("");
    await carregarHistorico(p.id);
  }

  async function carregarHistorico(id: string) {
    const r = await supabase.from("product_costs").select("*").eq("product_id", id).order("valid_from", { ascending: false });
    if (r.error) setErro(r.error.message);
    setHist((r.data ?? []) as CustoProduto[]);
  }

  // Registra um custo que valeu a partir de uma data (ex.: o que você pagou há um ano). Não muda o custo atual do produto.
  async function adicionarCusto(p: Product) {
    setErro("");
    if (!histData || !(num(histCusto) > 0)) {
      setErro("Informe a data e o custo.");
      return;
    }
    const { error } = await supabase.from("product_costs").insert({
      store_id: p.store_id,
      product_id: p.id,
      cost_price: num(histCusto),
      valid_from: new Date(`${histData}T00:00:00-03:00`).toISOString(),
    });
    if (error) {
      setErro(error.message);
      return;
    }
    setHistCusto("");
    setHistData("");
    await carregarHistorico(p.id);
  }

  async function removerCusto(c: CustoProduto) {
    if (!confirm("Remover esta linha do histórico de custo?")) return;
    const { error } = await supabase.from("product_costs").delete().eq("id", c.id);
    if (error) setErro(error.message);
    else await carregarHistorico(c.product_id);
  }

  async function salvarPromo(p: Product, alteracao: { promo_auto?: boolean; promo_min_margin?: number | null }) {
    setErro("");
    const { error } = await supabase.from("products").update(alteracao).eq("id", p.id);
    if (error) {
      setErro(error.message);
      return;
    }
    carregar();
  }

  async function salvarCampos(p: Product, alteracao: Record<string, number | null>) {
    setErro("");
    const { error } = await supabase.from("products").update(alteracao).eq("id", p.id);
    if (error) {
      setErro(/column|schema cache/i.test(error.message) ? "Não foi possível salvar agora. Tente de novo; se continuar, fale com o suporte." : error.message);
      return;
    }
    carregar();
  }

  // Imagem do produto = capa do primeiro anúncio relacionado que tiver foto
  function capaDoAnuncio(p: Product): string | null {
    const l = (anunciosDoProduto[p.id] ?? []).find((x) => x.thumbnail);
    return l?.thumbnail ? l.thumbnail.replace(/^http:\/\//, "https://") : null;
  }
  // Link da página pública do anúncio (usa o permalink salvo; senão monta pelo ID)
  function linkDoAnuncio(l: Listing): string | null {
    if (l.permalink) return l.permalink.replace(/^http:\/\//, "https://");
    const id = String(l.external_id ?? "");
    if (l.marketplace_id === "mercado_livre") {
      const m = id.match(/^([A-Z]{3})-?(\d+)/);
      return m ? `https://produto.mercadolivre.com.br/${m[1]}-${m[2]}` : null;
    }
    if (l.marketplace_id === "shopee" && l.ml_user_id) {
      const item = id.split(":")[0];
      return item ? `https://shopee.com.br/product/${l.ml_user_id}/${item}` : null;
    }
    return null;
  }
  async function usarImagem(p: Product) {
    const url = capaDoAnuncio(p);
    if (!url) return setErro("Esse produto ainda não tem anúncio com foto.");
    const { error } = await supabase.from("products").update({ imagem_url: url }).eq("id", p.id);
    if (error) return setErro(/column|schema cache/i.test(error.message) ? "Não foi possível salvar agora. Tente de novo; se continuar, fale com o suporte." : error.message);
    setProdutos((ps) => ps.map((x) => (x.id === p.id ? { ...x, imagem_url: url } : x)));
  }
  async function usarImagensEmMassa(alvo: Product[]) {
    setErro("");
    setAviso("");
    const itens = alvo.map((p) => ({ id: p.id, url: capaDoAnuncio(p) })).filter((x): x is { id: string; url: string } => !!x.url);
    if (itens.length === 0) return setAviso("Nenhum desses produtos tem anúncio com foto.");
    setMassaBusy(true);
    let ok = 0;
    try {
      for (let i = 0; i < itens.length; i += 15) {
        const lote = await Promise.all(itens.slice(i, i + 15).map((x) => supabase.from("products").update({ imagem_url: x.url }).eq("id", x.id)));
        const falha = lote.find((r) => r.error);
        if (falha?.error) {
          setErro(/column|schema cache/i.test(falha.error.message) ? "Não foi possível salvar agora. Tente de novo; se continuar, fale com o suporte." : falha.error.message);
          break;
        }
        ok += lote.length;
      }
    } finally {
      setMassaBusy(false);
    }
    if (ok > 0) setAviso(`${ok} produto(s) com a imagem do anúncio.`);
    carregar();
  }

  // Peso e medidas em massa: só muda o que estiver preenchido
  // Coloca os produtos selecionados numa família (ou tira da família, com nome vazio)
  async function aplicarFamilia(nome: string | null) {
    setErro("");
    setAviso("");
    const alvo = selVisiveis.length > 0 ? selVisiveis : produtos.filter((p) => sel.has(p.id));
    if (alvo.length === 0) return;
    if (!confirm(nome ? `Colocar ${alvo.length} produto(s) na família “${nome}”?` : `Tirar ${alvo.length} produto(s) da família?`)) return;
    const membros = nome ? produtos.filter((p) => p.grupo === nome && !alvo.some((a) => a.id === p.id)) : [];
    const ok = await gravarFamilia(alvo, nome);
    if (!ok) return;
    // Filho novo herda da família o que estiver vazio nele (custo, peso e medidas, NCM, CNPJ de compra)
    if (membros.length > 0) {
      const familia = valoresDaFamilia(membros);
      for (const c of CAMPOS_FAMILIA) {
        const v = familia[c];
        if (v == null || vazioFamilia(c, v)) continue;
        const ids = alvo.filter((p) => vazioFamilia(c, valorFamilia(p, c))).map((p) => p.id);
        for (let i = 0; i < ids.length; i += 100) await supabase.from("products").update(alteracaoFamilia(c, v)).in("id", ids.slice(i, i + 100));
      }
      await carregar();
    }
    setAviso(nome ? `${alvo.length} produto(s) na família “${nome}”.` : `${alvo.length} produto(s) fora de família.`);
    setFamiliaAberta(false);
    setFamiliaMassa("");
  }

  // Grava a família de uma lista de produtos (em partes de 100) e recarrega o armazém
  async function gravarFamilia(alvo: Product[], nome: string | null): Promise<boolean> {
    setMassaBusy(true);
    let falhou = false;
    try {
      for (let i = 0; i < alvo.length; i += 100) {
        const r = await supabase.from("products").update({ grupo: nome }).in("id", alvo.slice(i, i + 100).map((p) => p.id));
        if (r.error) {
          falhou = true;
          setErro("Não foi possível salvar a família de todos os produtos. Confira a lista e tente de novo.");
        }
      }
    } finally {
      setMassaBusy(false);
    }
    await carregar();
    return !falhou;
  }

  async function renomearFamilia(nome: string, itens: Product[]) {
    const novo = (prompt(`Novo nome da família “${nome}”:`, nome) ?? "").trim();
    if (!novo || novo === nome) return;
    setErro("");
    setAviso("");
    if (await gravarFamilia(itens, novo)) setAviso(`Família “${nome}” agora se chama “${novo}”.`);
  }

  async function desfazerFamilia(nome: string, itens: Product[]) {
    if (!confirm(`Desfazer a família “${nome}”? Os ${itens.length} produtos continuam no armazém, só deixam de estar juntos.`)) return;
    setErro("");
    setAviso("");
    if (await gravarFamilia(itens, null)) setAviso(`Família “${nome}” desfeita.`);
  }

  // Seleciona os produtos da família e mostra só ela, para editar custo, peso ou promoção de todos de uma vez
  function selecionarFamilia(nome: string, itens: Product[]) {
    setSel(new Set(itens.map((p) => p.id)));
    setGrupoFiltro(nome);
    setAba("todos");
  }

  async function aplicarPesoMassa() {
    setErro("");
    setAviso("");
    const alvo = selVisiveis.length > 0 ? selVisiveis : produtos.filter((p) => sel.has(p.id));
    if (alvo.length === 0) return;
    const alteracao: Record<string, number> = {};
    if (pesoMassa.peso.trim()) alteracao.peso_kg = num(pesoMassa.peso);
    if (pesoMassa.comp.trim()) alteracao.comprimento_cm = num(pesoMassa.comp);
    if (pesoMassa.larg.trim()) alteracao.largura_cm = num(pesoMassa.larg);
    if (pesoMassa.alt.trim()) alteracao.altura_cm = num(pesoMassa.alt);
    if (Object.keys(alteracao).length === 0) return setErro("Preencha pelo menos um campo (peso ou medidas).");
    if (!confirm(`Aplicar peso e medidas em ${alvo.length} produto(s)?`)) return;
    setMassaBusy(true);
    let falhas = 0;
    try {
      for (let i = 0; i < alvo.length; i += 100) {
        const r = await supabase.from("products").update(alteracao).in("id", alvo.slice(i, i + 100).map((p) => p.id));
        if (r.error) {
          falhas += Math.min(100, alvo.length - i);
          setErro(/column|schema cache/i.test(r.error.message) ? "Não foi possível salvar agora. Tente de novo; se continuar, fale com o suporte." : r.error.message);
        }
      }
    } finally {
      setMassaBusy(false);
    }
    setAviso(`${alvo.length - falhas} produto(s) com peso e medidas atualizados.`);
    setPesoAberto(false);
    setPesoMassa({ peso: "", comp: "", larg: "", alt: "" });
    setSel(new Set());
    carregar();
  }

  // Promoção automática em massa: liga/desliga e define a margem mínima de todos os selecionados
  async function aplicarPromoMassa() {
    setErro("");
    setAviso("");
    const alvo = selVisiveis.length > 0 ? selVisiveis : produtos.filter((p) => sel.has(p.id));
    if (alvo.length === 0) return;
    const alteracao: { promo_auto?: boolean; promo_min_margin?: number | null } = {};
    if (promoAuto !== "manter") alteracao.promo_auto = promoAuto === "ligar";
    if (promoMargemModo === "definir") {
      if (promoMargem.trim() === "" || !Number.isFinite(num(promoMargem))) return setErro("Informe a margem mínima (pode ser negativa, ex.: -5).");
      alteracao.promo_min_margin = num(promoMargem);
    } else if (promoMargemModo === "padrao") alteracao.promo_min_margin = null;
    if (Object.keys(alteracao).length === 0) return setErro("Escolha o que alterar.");
    const resumo = [
      promoAuto !== "manter" ? `promoção automática ${promoAuto === "ligar" ? "LIGADA" : "DESLIGADA"}` : "",
      promoMargemModo === "definir" ? `margem mínima ${promoMargem}%` : promoMargemModo === "padrao" ? "margem removida (não entra em promoção)" : "",
    ].filter(Boolean).join(" e ");
    if (!confirm(`Aplicar em ${alvo.length} produto(s): ${resumo}?`)) return;
    setMassaBusy(true);
    let falhas = 0;
    try {
      for (let i = 0; i < alvo.length; i += 100) {
        const r = await supabase.from("products").update(alteracao).in("id", alvo.slice(i, i + 100).map((p) => p.id));
        if (r.error) {
          falhas += Math.min(100, alvo.length - i);
          setErro(r.error.message);
        }
      }
    } finally {
      setMassaBusy(false);
    }
    setAviso(`${alvo.length - falhas} produto(s) atualizados: ${resumo}.`);
    setPromoAberta(false);
    setSel(new Set());
    carregar();
  }

  async function trocarEmpresa(p: Product, id: string) {
    const { error } = await supabase.from("products").update({ company_id: id || null }).eq("id", p.id);
    if (error) setErro(error.message);
    else carregar();
  }

  async function remover(p: Product) {
    if (!confirm(`Excluir "${p.name}"?`)) return;
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    if (error) setErro("Não foi possível excluir: o produto tem vendas registradas.");
    else carregar();
  }

  /* ---------- Planilha ---------- */
  async function escolherArquivo(f: File | undefined) {
    setErro("");
    setAviso("");
    setLinhas([]);
    setErrosPlanilha([]);
    if (!f) return;
    setArquivo(f.name);
    try {
      const r = await lerPlanilha(f);
      setLinhas(r.linhas);
      setErrosPlanilha(r.erros);
    } catch (e) {
      setErro("Não consegui ler o arquivo. Use o modelo em Excel (.xlsx). " + mensagemErro(e));
    }
  }

  async function importar() {
    setErro("");
    setAviso("");
    setImportando(true);
    try {
      const { data } = await supabase.auth.getSession();
      const uid = data.session ? await lojaAtual() : undefined;
      if (!uid) throw new Error("Sessão expirada. Entre novamente.");

      // O que já existe: campos em branco na planilha não apagam o que está salvo.
      const existentes = new Map<string, Product>();
      const skus = linhas.map((l) => l.sku);
      for (let i = 0; i < skus.length; i += 200) {
        const r = await supabase.from("products").select("*").in("sku", skus.slice(i, i + 200));
        if (r.error) throw new Error(r.error.message);
        (r.data ?? []).forEach((p) => existentes.set(p.sku as string, p as Product));
      }

      const porCnpj = new Map(empresas.map((c) => [semDigitos(c.cnpj), c.id]));
      const agora = new Date().toISOString();
      const registros = linhas.map((l) => {
        const antigo = existentes.get(l.sku);
        // Sem custo na planilha: produto novo entra com custo 0; produto existente mantém o custo e só atualiza nome e demais campos.
        const custo = l.custo != null ? l.custo : antigo ? Number(antigo.cost_price) : 0;
        return {
          store_id: uid,
          sku: l.sku,
          name: l.nome,
          cost_price: custo,
          ean: l.ean ?? antigo?.ean ?? null,
          ncm: l.ncm ?? antigo?.ncm ?? null,
          stock_qty: l.estoque ?? antigo?.stock_qty ?? 0,
          company_id: (l.cnpj && porCnpj.get(semDigitos(l.cnpj))) || antigo?.company_id || null,
          cost_updated_at: antigo && Number(antigo.cost_price) === custo ? antigo.cost_updated_at : agora,
        };
      });

      const ids: string[] = [];
      for (let i = 0; i < registros.length; i += 200) {
        const r = await supabase
          .from("products")
          .upsert(registros.slice(i, i + 200), { onConflict: "store_id,sku" })
          .select("id");
        if (r.error) throw new Error(r.error.message);
        (r.data ?? []).forEach((x) => ids.push(x.id as string));
      }

      const novos = linhas.filter((l) => !existentes.has(l.sku)).length;
      const semCusto = linhas.filter((l) => l.custo == null && !existentes.has(l.sku)).length;
      const custoMudou = linhas.filter((l) => l.custo != null && existentes.has(l.sku) && Number(existentes.get(l.sku)?.cost_price) !== l.custo).length;
      setAviso(
        `${linhas.length} produtos importados (${novos} novos, ${linhas.length - novos} atualizados).` +
          (semCusto > 0 ? ` ${semCusto} entraram sem custo.` : "") +
          (custoMudou > 0 ? ` O custo foi substituído em ${custoMudou}; o custo anterior fica no Histórico.` : "")
      );
      setLinhas([]);
      setArquivo("");
      if (entrada.current) entrada.current.value = "";
      carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(false);
    }
  }

  const f = (k: keyof typeof formVazio, v: string) => setForm((x) => ({ ...x, [k]: v }));

  // Exporta a lista que está na tela (busca, filtros e aba aplicados) no formato do modelo de importação
  const [exportando, setExportando] = useState(false);
  async function exportarPlanilha() {
    setExportando(true);
    setErro("");
    try {
      const cnpjDe = new Map(empresas.map((c) => [c.id, c.cnpj ? formatarCnpj(c.cnpj) : ""]));
      const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
      await exportarProdutos(
        visiveis.map((p) => ({
          sku: p.sku ?? "",
          nome: p.name,
          custo: Number(p.cost_price) || null,
          ean: p.ean ?? "",
          ncm: p.ncm ?? "",
          estoque: Number(p.stock_qty) || 0,
          cnpj: (p.company_id && cnpjDe.get(p.company_id)) || "",
        })),
        `produtos-armazem-${hoje}.xlsx`
      );
    } catch (e) {
      setErro("Não consegui gerar a planilha. " + mensagemErro(e));
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title !text-2xl">Produtos armazém</h1>
          <p className="mt-1 text-sm text-slate-600">O cadastro dos produtos que você tem em estoque, com o custo de cada um.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={painel === "excel" ? "btn" : "btn-ghost"} onClick={() => setPainel(painel === "excel" ? null : "excel")}>
            Importar planilha
          </button>
          <button
            className="btn-ghost"
            onClick={exportarPlanilha}
            disabled={exportando || visiveis.length === 0}
            title="Baixa em Excel os produtos da lista (com a busca e os filtros aplicados): SKU, nome, custo, EAN, NCM, estoque e CNPJ de compra"
          >
            {exportando ? "Exportando…" : "Exportar planilha"}
          </button>
          <button className="btn-ghost" disabled={massaBusy} title="Puxa a capa do primeiro anúncio relacionado para os produtos filtrados que ainda não têm imagem" onClick={() => usarImagensEmMassa(visiveis.filter((p) => !p.imagem_url))}>
            {massaBusy ? "Puxando…" : "Puxar imagens dos anúncios"}
          </button>
          <Link href="/dashboard/produtos/nfe" className="btn-ghost">
            Importar XML da nota
          </Link>
          <button className={painel === "manual" ? "btn" : "btn"} onClick={() => setPainel(painel === "manual" ? null : "manual")}>
            Novo produto
          </button>
        </div>
      </div>

      {painel === "manual" && (
        <form onSubmit={adicionar} className="card grid grid-cols-2 gap-3 md:grid-cols-6">
          <div className="col-span-2">
            <label className="label">Tipo do produto *</label>
            <select className="input" value={form.tipo} onChange={(e) => f("tipo", e.target.value)}>
              <option value="unico">Produto único (unitário)</option>
              <option value="familia">Família com variantes (cor, tamanho…)</option>
              <option value="kit">Kit / produto aleatório (soma de outros produtos)</option>
            </select>
            {form.tipo === "kit" && <p className="mt-1 text-xs text-slate-500">O custo do kit vem da soma das peças. Depois de salvar, você escolhe as peças e as quantidades.</p>}
            {form.tipo === "familia" && <p className="mt-1 text-xs text-slate-500">Informe o nome da família, as cores e os tamanhos: o sistema cria um produto único para cada combinação, todos na mesma família.</p>}
          </div>
          {form.tipo === "kit" && grupos.length > 0 && (
            <div className="col-span-2 md:col-span-4">
              <label className="label">Como criar o kit</label>
              <select className="input" value={form.kitDeGrupo} onChange={(e) => f("kitDeGrupo", e.target.value)}>
                <option value="">Um kit só (escolho as peças depois)</option>
                <option value="sim">Um kit para cada produto de uma família (ex.: Kit 2 bermudas, de cada cor e tamanho)</option>
              </select>
            </div>
          )}
          {form.tipo === "kit" && form.kitDeGrupo === "sim" ? (
            <>
              <div className="col-span-2">
                <label className="label">Família *</label>
                <select className="input" value={form.kitGrupo} onChange={(e) => f("kitGrupo", e.target.value)} required>
                  <option value="">Escolher…</option>
                  {grupos.map(([g, q]) => (
                    <option key={g} value={g}>{g} ({q} variantes)</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Peças de cada variante *</label>
                <input className="input" inputMode="decimal" value={form.kitN} onChange={(e) => f("kitN", e.target.value)} required />
              </div>
              <div>
                <label className="label">Prefixo do SKU</label>
                <input className="input" placeholder={`KIT${num(form.kitN) || 2}-`} value={form.kitPrefixo} onChange={(e) => f("kitPrefixo", e.target.value)} />
              </div>
              <p className="col-span-2 text-xs text-slate-500 md:col-span-6">
                Cada kit recebe o SKU do prefixo + SKU da variante (ex.: {(form.kitPrefixo.trim() || `KIT${num(form.kitN) || 2}-`).toUpperCase()}{produtos.find((p) => p.grupo === form.kitGrupo)?.sku ?? "SKU-DA-VARIANTE"}) e o custo da soma das peças, que acompanha o custo da variante.
              </p>
            </>
          ) : (
            <>
              <div>
                <label className="label">{form.tipo === "familia" ? "SKU base *" : "SKU *"}</label>
                <input className="input" placeholder={form.tipo === "familia" ? "CAM-POLO" : ""} value={form.sku} onChange={(e) => f("sku", e.target.value)} required />
              </div>
              <div className="col-span-2">
                <label className="label">{form.tipo === "familia" ? "Nome da família *" : "Nome *"}</label>
                <input className="input" placeholder={form.tipo === "familia" ? "Camisa Polo Masculina" : ""} value={form.nome} onChange={(e) => f("nome", e.target.value)} required />
              </div>
              {form.tipo === "familia" && (
                <>
                  <div className="col-span-2">
                    <label className="label">Cores (separe por vírgula)</label>
                    <input className="input" placeholder="Branco, Preto, Azul" value={form.cores} onChange={(e) => f("cores", e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="label">Tamanhos (separe por vírgula)</label>
                    <input className="input" placeholder="P, M, G, GG" value={form.tamanhos} onChange={(e) => f("tamanhos", e.target.value)} />
                  </div>
                  <p className="col-span-2 text-xs text-slate-500 md:col-span-6">
                    Serão criadas {(Math.max(form.cores.split(/[,\n]/).filter((x) => x.trim()).length, 1)) * (Math.max(form.tamanhos.split(/[,\n]/).filter((x) => x.trim()).length, 1))} variantes, todas no grupo “{form.nome.trim() || "nome do modelo"}”, com o mesmo custo, estoque e CNPJ abaixo (depois você ajusta cada uma).
                  </p>
                </>
              )}
              <div>
                <label className="label">Custo (R$) *</label>
                <input className="input" inputMode="decimal" value={form.custo} onChange={(e) => f("custo", e.target.value)} required={form.tipo !== "kit"} />
              </div>
            </>
          )}
          <div>
            <label className="label">Estoque</label>
            <input className="input" inputMode="decimal" value={form.estoque} onChange={(e) => f("estoque", e.target.value)} />
          </div>
          {form.tipo !== "familia" && !(form.tipo === "kit" && form.kitDeGrupo === "sim") && (
            <div>
              <label className="label">EAN</label>
              <input className="input" inputMode="numeric" value={form.ean} onChange={(e) => f("ean", e.target.value)} />
            </div>
          )}
          <div>
            <label className="label">NCM</label>
            <input className="input" inputMode="numeric" value={form.ncm} onChange={(e) => f("ncm", e.target.value)} />
          </div>
          <div>
            <label className="label">Peso (kg)</label>
            <input className="input" inputMode="decimal" value={form.peso} onChange={(e) => f("peso", e.target.value)} placeholder="0,35" />
          </div>
          <div className="col-span-2 grid grid-cols-3 gap-3">
            <div>
              <label className="label">Comprimento (cm)</label>
              <input className="input" inputMode="decimal" value={form.comp} onChange={(e) => f("comp", e.target.value)} />
            </div>
            <div>
              <label className="label">Largura (cm)</label>
              <input className="input" inputMode="decimal" value={form.larg} onChange={(e) => f("larg", e.target.value)} />
            </div>
            <div>
              <label className="label">Altura (cm)</label>
              <input className="input" inputMode="decimal" value={form.alt} onChange={(e) => f("alt", e.target.value)} />
            </div>
          </div>
          <div className="col-span-2">
            <label className="label">CNPJ de compra</label>
            <select className="input" value={form.company} onChange={(e) => f("company", e.target.value)}>
              <option value="">Nenhum</option>
              {empresas.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2 flex items-end md:col-span-2">
            <button className="btn">Cadastrar</button>
          </div>
        </form>
      )}

      {painel === "excel" && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-ghost" onClick={() => baixarModelo()}>Baixar modelo (.xlsx)</button>
            <span className="text-sm text-slate-600">
              Preencha o modelo e envie abaixo. SKUs que já existem são atualizados. Para acertar custos em massa, use “Exportar planilha”, preencha a coluna Custo e importe o mesmo arquivo.
            </span>
          </div>
          <div>
            <input
              ref={entrada}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => escolherArquivo(e.target.files?.[0])}
              className="block text-sm file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-sm hover:file:bg-slate-100"
            />
          </div>
          {arquivo && (
            <div className="space-y-2 text-sm">
              <p>
                <strong>{linhas.length}</strong> linhas prontas para importar em <span className="font-mono text-xs">{arquivo}</span>.
              </p>
              {errosPlanilha.length > 0 && (
                <ul className="max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-red-700">
                  {errosPlanilha.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
              {linhas.length > 0 && (
                <button className="btn" onClick={importar} disabled={importando}>
                  {importando ? "Importando…" : `Importar ${linhas.length} produtos`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {erro && <p className="text-sm text-red-700">{erro}</p>}
      {aviso && <p className="text-sm text-emerald-800">{aviso}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[320px] flex-1 items-center overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20 md:max-w-xl">
          <select className="h-10 border-0 border-r border-slate-200 bg-transparent px-3 text-sm outline-none" value={campoBusca} onChange={(e) => setCampoBusca(e.target.value as typeof campoBusca)} aria-label="Pesquisar em">
            <option value="tudo">Nome / SKU / EAN</option>
            <option value="nome">Nome</option>
            <option value="sku">SKU</option>
            <option value="ean">EAN</option>
          </select>
          <input className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" placeholder="ex.: camisa polo G  (todas as palavras) · use vírgula para buscar mais de uma coisa" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <select className="input h-10 w-auto py-0" value={statusMap} onChange={(e) => setStatusMap(e.target.value as typeof statusMap)} aria-label="Status mapeado">
          <option value="todos">Status mapeado</option>
          <option value="sim">Mapeado</option>
          <option value="nao">Não mapeado</option>
        </select>
        <select className="input h-10 w-auto py-0" value={mpFiltro} onChange={(e) => setMpFiltro(e.target.value)} aria-label="Marketplace">
          <option value="todos">Marketplace</option>
          <option value="mercado_livre">Mercado Livre</option>
          <option value="shopee">Shopee</option>
          <option value="tiktok">TikTok Shop</option>
        </select>
        <select className="input h-10 w-auto py-0" value={custoFiltro} onChange={(e) => setCustoFiltro(e.target.value as typeof custoFiltro)} aria-label="Status de custo">
          <option value="todos">Status de custo</option>
          <option value="sem">Sem custo ({semCustoQtd})</option>
          <option value="com">Com custo</option>
        </select>
        <select className="input h-10 w-auto py-0" value={estoqueFiltro} onChange={(e) => setEstoqueFiltro(e.target.value as typeof estoqueFiltro)} aria-label="Status de estoque">
          <option value="todos">Status de estoque</option>
          <option value="com">Com estoque</option>
          <option value="sem">Sem estoque</option>
        </select>
        {filtrando && (
          <button type="button" className="text-sm font-medium text-brand hover:underline" onClick={() => { setBusca(""); setStatusMap("todos"); setMpFiltro("todos"); setEstoqueFiltro("todos"); setCampoBusca("tudo"); }}>
            Limpar filtros
          </button>
        )}
        <span className="ml-auto font-mono text-xs text-slate-500">{visiveis.length} de {produtos.length} produtos</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ["todos", "Tudo", contagem.todos],
          ["unico", "Único", contagem.unico],
          ["kit", "KIT / Produto aleatório", contagem.kit],
          ["familias", "Famílias", contagem.familias],
        ] as const).map(([id, nome, qtd]) => (
          <button
            key={id}
            type="button"
            onClick={() => setAba(id)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${aba === id ? "bg-brand text-white" : "bg-white text-slate-600 shadow-soft hover:bg-brand-light"}`}
          >
            {nome} <span className={`ml-1 text-xs ${aba === id ? "text-white/70" : "text-slate-400"}`}>{qtd}</span>
          </button>
        ))}
      </div>

      {aba === "kit" && <GerarKits onConcluido={carregar} />}

      {grupoFiltro && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-brand-light px-3 py-1 font-medium text-brand">Família: {grupoFiltro}</span>
          <button className="text-brand hover:underline" onClick={() => setGrupoFiltro(null)}>Ver todos os produtos</button>
        </div>
      )}
      {busca.trim() !== "" && visiveis.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-slate-600">
            <b>{visiveis.length}</b> {visiveis.length === 1 ? "produto encontrado" : "produtos encontrados"} para “{busca.trim()}”
          </span>
          {!todosMarcados ? (
            <button className="btn" onClick={marcarTodos}>Selecionar os {visiveis.length} encontrados</button>
          ) : (
            <button className="btn-ghost" onClick={marcarTodos}>Desmarcar os encontrados</button>
          )}
          <span className="text-xs text-slate-500">Depois desmarque na lista o que não quiser e use “Editar custo em massa”.</span>
        </div>
      )}
      {sel.size > 0 && (
        <div className="card flex flex-wrap items-center gap-3 border-brand/30 bg-brand-light/40 p-3">
          <span className="text-sm font-semibold">{sel.size} selecionado(s)</span>
          {!massaAberta && (
            <button className="btn" onClick={() => { setMassaAberta(true); setPromoAberta(false); setMassaData(hojeISO()); }}>Editar custo em massa</button>
          )}
          {!promoAberta && (
            <button className="btn" onClick={() => { setPromoAberta(true); setMassaAberta(false); setPesoAberto(false); }}>Promoção automática / margem mínima</button>
          )}
          {!pesoAberto && (
            <button className="btn" onClick={() => { setPesoAberto(true); setPromoAberta(false); setMassaAberta(false); }}>Peso e medidas</button>
          )}
          {!familiaAberta && (
            <button className="btn" onClick={() => { setFamiliaAberta(true); setPesoAberto(false); setPromoAberta(false); setMassaAberta(false); }}>Família</button>
          )}
          <button className="btn" disabled={massaBusy} onClick={() => usarImagensEmMassa(produtos.filter((p) => sel.has(p.id)))}>Usar imagem do anúncio</button>
          <button className="text-sm text-slate-600 hover:underline" onClick={() => { setSel(new Set()); setMassaAberta(false); setPromoAberta(false); setFamiliaAberta(false); }}>Limpar seleção</button>
          {familiaAberta && (
            <div className="flex w-full flex-wrap items-end gap-3">
              <div>
                <label className="label" htmlFor="familia-massa">Nome da família</label>
                <input
                  id="familia-massa"
                  className="input h-10 w-72"
                  list="familias-existentes"
                  placeholder="ex.: Camisa Polo Zíper"
                  value={familiaMassa}
                  onChange={(e) => setFamiliaMassa(e.target.value)}
                />
                <datalist id="familias-existentes">
                  {nomesFamilias.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>
              <button className="btn" disabled={massaBusy || !familiaMassa.trim()} onClick={() => aplicarFamilia(familiaMassa.trim())}>
                Colocar na família
              </button>
              <button className="btn-ghost" disabled={massaBusy} onClick={() => aplicarFamilia(null)}>
                Tirar da família
              </button>
              <button className="btn-ghost" disabled={massaBusy} onClick={() => setFamiliaAberta(false)}>
                Cancelar
              </button>
            </div>
          )}
          {pesoAberto && (
            <div className="flex w-full flex-wrap items-end gap-3">
              {([["peso", "Peso (kg)"], ["comp", "Comprimento (cm)"], ["larg", "Largura (cm)"], ["alt", "Altura (cm)"]] as const).map(([k, rot]) => (
                <div key={k}>
                  <label className="label">{rot}</label>
                  <input className="input h-10 w-32" inputMode="decimal" value={pesoMassa[k]} onChange={(e) => setPesoMassa((v) => ({ ...v, [k]: e.target.value }))} />
                </div>
              ))}
              <button className="btn" disabled={massaBusy} onClick={aplicarPesoMassa}>{massaBusy ? "Aplicando…" : "Aplicar"}</button>
              <button className="btn-ghost" disabled={massaBusy} onClick={() => setPesoAberto(false)}>Cancelar</button>
              <p className="w-full text-xs text-slate-600">Só muda o que estiver preenchido. O peso cúbico (comprimento x largura x altura / 6000) é calculado sozinho e usado no frete do Mercado Livre.</p>
            </div>
          )}
          {promoAberta && (
            <div className="flex w-full flex-wrap items-end gap-3">
              <div>
                <label className="label">Promoção automática</label>
                <select className="input h-10 py-0" value={promoAuto} onChange={(e) => setPromoAuto(e.target.value as typeof promoAuto)}>
                  <option value="ligar">Ligar nos selecionados</option>
                  <option value="desligar">Desligar nos selecionados</option>
                  <option value="manter">Não mudar</option>
                </select>
              </div>
              <div>
                <label className="label">Margem mínima da promoção</label>
                <select className="input h-10 py-0" value={promoMargemModo} onChange={(e) => setPromoMargemModo(e.target.value as typeof promoMargemModo)}>
                  <option value="definir">Definir margem (%)</option>
                  <option value="padrao">Remover a margem (não entra)</option>
                  <option value="manter">Não mudar</option>
                </select>
              </div>
              {promoMargemModo === "definir" && (
                <div>
                  <label className="label">Margem mínima (%)</label>
                  <input className="input h-10 w-28" inputMode="decimal" placeholder="10 ou -5" value={promoMargem} onChange={(e) => setPromoMargem(e.target.value)} />
                </div>
              )}
              <button className="btn" disabled={massaBusy} onClick={aplicarPromoMassa}>{massaBusy ? "Aplicando…" : "Aplicar"}</button>
              <button className="btn-ghost" disabled={massaBusy} onClick={() => setPromoAberta(false)}>Cancelar</button>
              <p className="w-full text-xs text-slate-600">Com a promoção automática ligada, ao clicar em “Aplicar promoções” na Central de promoções o sistema entra nas promoções do Mercado Livre desses SKUs, no preço que entrega exatamente a margem mínima, e cria um desconto próprio (preço riscado) nos anúncios que não estão em promoção. Pode ser negativa para aceitar prejuízo.</p>
            </div>
          )}
          {massaAberta && (
            <div className="flex w-full flex-wrap items-end gap-3">
              <div>
                <label className="label">Como alterar</label>
                <select className="input h-10 py-0" value={massaModo} onChange={(e) => setMassaModo(e.target.value as "valor" | "percentual")}>
                  <option value="valor">Definir novo custo (R$)</option>
                  <option value="percentual">Aumentar/reduzir em %</option>
                </select>
              </div>
              <div>
                <label className="label">{massaModo === "valor" ? "Novo custo un. (R$)" : "Percentual (ex.: 5 ou -10)"}</label>
                <input className="input h-10 w-40" inputMode="decimal" value={massaValor} onChange={(e) => setMassaValor(e.target.value)} placeholder={massaModo === "valor" ? "0,00" : "5"} />
              </div>
              <div>
                <label className="label">Vale a partir de</label>
                <input type="date" className="input h-10" max={hojeISO()} value={massaData} onChange={(e) => setMassaData(e.target.value)} />
              </div>
              <button className="btn" disabled={massaBusy} onClick={aplicarMassa}>{massaBusy ? "Aplicando…" : "Aplicar"}</button>
              <button className="btn-ghost" disabled={massaBusy} onClick={() => setMassaAberta(false)}>Cancelar</button>
              <p className="w-full text-xs text-slate-600">O custo anterior continua no Histórico. Vendas já feitas não mudam; com data passada, só entra no histórico e vale para vendas sem custo gravado.</p>
            </div>
          )}
        </div>
      )}

      {aba === "familias" ? (
        <div className="tabela-pro overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/80">
              <tr>
                <th className="th">Família</th>
                <th className="th">Produtos</th>
                <th className="th">Estoque</th>
                <th className="th">Custo un.</th>
                <th className="th"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {familiasVisiveis.length === 0 && (
                <tr>
                  <td className="td whitespace-normal text-slate-500" colSpan={5}>
                    {filtrando
                      ? "Nenhuma família para essa busca."
                      : "Nenhuma família ainda. Na aba Tudo, selecione as variantes de um mesmo modelo e use “Família”, ou crie em “Novo produto” › Família com variantes."}
                  </td>
                </tr>
              )}
              {familiasVisiveis.map(([nome, itens]) => {
                const custos = itens.map((x) => Number(x.cost_price) || 0).filter((c) => c > 0);
                const min = custos.length ? Math.min(...custos) : 0;
                const max = custos.length ? Math.max(...custos) : 0;
                const estoque = itens.reduce((t, x) => t + (Number(x.stock_qty) || 0), 0);
                const soKits = itens.every((x) => tipoDe(x) === "kit");
                return (
                  <tr key={nome} className="transition-colors hover:bg-slate-50/70">
                    <td className="td max-w-[380px] whitespace-normal">
                      <button
                        type="button"
                        className="text-left font-medium text-slate-900 hover:text-brand hover:underline"
                        onClick={() => setFamiliaPainel(nome)}
                        title="Abrir a família: dados do pai e produtos"
                      >
                        {nome}
                      </button>
                      {soKits && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">kits</span>}
                    </td>
                    <td className="td">{itens.length}</td>
                    <td className="td">{campo(estoque)} un.</td>
                    <td className="td">
                      {custos.length ? (min === max ? brl(min) : `${brl(min)} a ${brl(max)}`) : <span className="text-amber-700">sem custo</span>}
                      {custos.length > 0 && custos.length < itens.length && (
                        <span className="block text-[11px] text-amber-700">{itens.length - custos.length} sem custo</span>
                      )}
                    </td>
                    <td className="td">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => {
                            setGrupoFiltro(nome);
                            setAba("todos");
                          }}
                        >
                          Ver produtos
                        </button>
                        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => selecionarFamilia(nome, itens)} title="Seleciona os produtos da família para editar custo, peso ou promoção de todos de uma vez">
                          Selecionar todos
                        </button>
                        <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={massaBusy} onClick={() => renomearFamilia(nome, itens)}>
                          Renomear
                        </button>
                        <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={massaBusy} onClick={() => desfazerFamilia(nome, itens)}>
                          Desfazer
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {familiasVisiveis.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
              {filtrados.filter((x) => !x.grupo).length} produto(s) sem família. Para juntar, selecione na aba Tudo e use “Família”.
            </p>
          )}
        </div>
      ) : (
      <>
      {visiveis.length > 0 && controlesPagina}
      <div className="tabela-pro overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50/80">
            <tr>
              <th className="th w-8"><input type="checkbox" checked={todosMarcados} onChange={marcarTodos} aria-label="Selecionar todos os filtrados" title="Selecionar todos os filtrados" /></th>
              <th className="th">Produto</th>
              <th className="th">Tipo</th>
              <th className="th">CNPJ compra</th>
              <th className="th">Custo un.</th>
              {mostraCreditos && <th className="th">Créditos un.</th>}
              <th className="th">Estoque</th>
              <th className="th">Anúncios</th>
              <th className="th" title="Peso real (kg) e medidas (cm). O peso cúbico é calculado sozinho.">Peso e medidas</th>
              <th className="th" title="Margem líquida do Mercado Livre: também é a mínima para aceitar uma promoção. Pode ser negativa (ex.: -5) para aceitar prejuízo.">Margem ML %</th>
              <th className="th" title="Margem e preço de venda salvos na calculadora do TikTok Shop">Margem TikTok %</th>
              <th className="th" title="Margem e preço de venda da Shopee">Margem Shopee %</th>
              <th className="th"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visiveis.length === 0 && (
              <tr>
                <td className="td text-slate-500" colSpan={mostraCreditos ? 13 : 12}>
                  {produtos.length === 0 ? "Nenhum produto ainda. Use “Novo produto”, a planilha ou o XML da nota." : "Nada encontrado para essa busca."}
                </td>
              </tr>
            )}
            {daPagina.map((p) => {
              const aberto = histId === p.id;
              const ehKit = tipoDe(p) === "kit";
              const pecas = componentes[p.id] ?? [];
              const kitComposto = ehKit && pecas.length > 0;
              const cred = Number(p.icms_credit) + Number(p.pis_credit) + Number(p.cofins_credit);
              return (
                <Fragment key={p.id}>
                <tr className={`transition-colors hover:bg-slate-50/70 ${sel.has(p.id) ? "bg-brand-light/30" : ""}`}>
                  <td className="td w-8"><input type="checkbox" checked={sel.has(p.id)} onChange={() => alternar(p.id)} aria-label={`Selecionar ${p.sku}`} /></td>
                  <td className="td max-w-[380px] whitespace-normal">
                  <div className="flex items-center gap-3">
                    <div className="group/img relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                      {p.imagem_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.imagem_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-300">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="1.6" /><path d="m21 15-5-5L5 21" /></svg>
                        </div>
                      )}
                      {p.imagem_url && capaDoAnuncio(p) && capaDoAnuncio(p) !== p.imagem_url && (
                        <button type="button" onClick={() => usarImagem(p)} title="Atualizar com a capa do anúncio" className="absolute inset-0 hidden items-center justify-center bg-black/50 text-[10px] font-semibold text-white group-hover/img:flex">atualizar</button>
                      )}
                    </div>
                    <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setProdutoAberto(p.id)}
                      className="block max-w-full truncate text-left font-medium text-slate-900 hover:text-brand hover:underline"
                      title={`${p.name}: ver detalhes`}
                    >
                      {p.name}
                    </button>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-400">{p.sku}</span>
                      {!p.imagem_url && capaDoAnuncio(p) && (
                        <button type="button" onClick={() => usarImagem(p)} className="rounded-md bg-brand-light px-1.5 py-0.5 text-[10px] font-semibold text-brand hover:underline">usar imagem do anúncio</button>
                      )}
                    </div>
                    {p.grupo && (
                      <button type="button" className="ml-2 rounded bg-brand-light px-1.5 py-0.5 text-[10px] font-semibold text-brand hover:underline" title={`Família: ${p.grupo}. Clique para ver só esta família`} onClick={() => setGrupoFiltro(grupoFiltro === p.grupo ? null : p.grupo ?? null)}>
                        família · {p.grupo.length > 28 ? p.grupo.slice(0, 28) + "…" : p.grupo}
                      </button>
                    )}
                  </div>
                  </div>
                  </td>
                  <td className="td">
                    <select
                      className="input w-[112px] py-1"
                      value={tipoDe(p)}
                      onChange={async (e) => {
                        const { error } = await supabase.from("products").update({ tipo: e.target.value }).eq("id", p.id);
                        if (error) setErro(error.message);
                        else carregar();
                      }}
                    >
                      <option value="unico">Único</option>
                      <option value="kit">KIT / Aleatório</option>
                    </select>
                  </td>
                  <td className="td">
                    <select className="input w-[150px] py-1" value={p.company_id ?? ""} onChange={(e) => trocarEmpresa(p, e.target.value)}>
                      <option value="">—</option>
                      {empresas.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.cnpj ? ` · ${formatarCnpj(c.cnpj)}` : ""}</option>
                      ))}
                    </select>
                  </td>
                  <td className="td">
                    {kitComposto ? (
                      <div title="Soma do custo das peças do kit. Atualiza sozinho quando o custo de uma peça mudar.">
                        <span className="font-medium">{brl(Number(p.cost_price))}</span>
                        <div className="font-mono text-[10px] text-emerald-700">soma das peças</div>
                      </div>
                    ) : (
                      <input
                        key={`c${p.id}${p.cost_price}`}
                        className="input w-[84px] py-1"
                        inputMode="decimal"
                        defaultValue={campo(Number(p.cost_price))}
                        onBlur={(e) => salvarCampo(p, "cost_price", e.target.value)}
                      />
                    )}
                  </td>
                  {mostraCreditos && (
                    <td className="td text-slate-600" title="ICMS + PIS + COFINS por unidade, vindos do XML (valem no Lucro Real)">
                      {cred > 0 ? brl(cred) : "—"}
                    </td>
                  )}
                  <td className="td">
                    <input
                      key={`e${p.id}${p.stock_qty}`}
                      className="input w-[64px] py-1"
                      inputMode="decimal"
                      defaultValue={campo(Number(p.stock_qty))}
                      onBlur={(e) => salvarCampo(p, "stock_qty", e.target.value)}
                    />
                  </td>
                  <td className="td">
                    <div className="flex items-center gap-1.5">
                      <span className="group relative">
                        <span className="cursor-default font-mono text-xs underline decoration-dotted">{anuncios[p.id] ?? 0}</span>
                        {(anunciosDoProduto[p.id]?.length ?? 0) > 0 && (
                          <span className="absolute left-0 top-full z-40 hidden w-80 pt-1 group-hover:block">
                            <span className="block max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-left text-xs shadow-xl">
                              {anunciosDoProduto[p.id].slice(0, 5).map((l) => {
                                const a = analisarAnuncio(l, p, empresas.find((c) => c.id === l.company_id) ?? empresas[0] ?? null, { pct: 12, fixo: 6 });
                                const roi = a && a.custo > 0 ? (a.lucro / a.custo) * 100 : null;
                                const link = linkDoAnuncio(l);
                                const foto = l.thumbnail ? l.thumbnail.replace(/^http:\/\//, "https://") : null;
                                return (
                                  <span key={l.id} className="mb-2 block border-b border-slate-100 pb-2 last:mb-0 last:border-0 last:pb-0">
                                    <span className="mb-1 flex items-center gap-1.5">
                                      {(() => {
                                        const mp = MARKETPLACES[l.marketplace_id];
                                        return (
                                          <span className={`inline-flex h-4 shrink-0 items-center rounded-full px-1.5 text-[9px] font-bold ${mp?.cls ?? "bg-slate-200 text-slate-700"}`}>
                                            {mp?.nome ?? l.marketplace_id}
                                          </span>
                                        );
                                      })()}
                                      <span className="truncate text-[11px] font-semibold text-slate-800">
                                        {(l.ml_user_id && nomesContas[`${l.marketplace_id}:${l.ml_user_id}`]) || (l.ml_user_id ? `Conta ${l.ml_user_id}` : "Conta não identificada")}
                                      </span>
                                    </span>
                                    <span className="mb-1 flex items-start gap-2">
                                      {foto ? (
                                        <img src={foto} alt="" className="h-12 w-12 shrink-0 rounded border border-slate-200 object-cover" />
                                      ) : (
                                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-[9px] text-slate-400">sem foto</span>
                                      )}
                                      <span className="min-w-0 flex-1">
                                        <span className="line-clamp-2 block text-[11px] leading-snug text-slate-800" title={l.title ?? ""}>{l.title || "Anúncio sem título"}</span>
                                        <span className="block truncate font-mono text-[10px] text-slate-500">{l.external_id}</span>
                                      </span>
                                    </span>
                                    <span className="block">Preço do anúncio: <b>{brl(Number(l.price))}</b></span>
                                    {a ? (
                                      <span className="block">
                                        Sobra: <b className={a.lucro < 0 ? "text-red-700" : "text-emerald-700"}>{brl(a.lucro)}</b> · Margem: <b>{a.margem.toFixed(1).replace(".", ",")}%</b> · ROI: <b>{roi != null ? roi.toFixed(0) : "—"}%</b>
                                      </span>
                                    ) : (
                                      <span className="block text-slate-400">Sem custo cadastrado para calcular.</span>
                                    )}
                                    {link && (
                                      <a href={link} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-medium text-brand hover:bg-brand-light">
                                        Ver anúncio ↗
                                      </a>
                                    )}
                                  </span>
                                );
                              })}
                              {anunciosDoProduto[p.id].length > 5 && <span className="block text-[10px] text-slate-400">+ {anunciosDoProduto[p.id].length - 5} anúncios</span>}
                            </span>
                          </span>
                        )}
                      </span>
                      {(
                        [
                          ["mercado_livre", "ML", "Mercado Livre", "bg-[#FFE600] text-[#333]"],
                          ["shopee", "SH", "Shopee", "bg-[#EE4D2D] text-white"],
                          ["tiktok", "TT", "TikTok Shop", "bg-[#111] text-white"],
                        ] as const
                      )
                        .filter(([id]) => (mapaMp[p.id]?.[id] ?? 0) > 0)
                        .map(([id, sigla, nome, cls]) => (
                          <span key={id} title={`Mapeado no ${nome} (${mapaMp[p.id][id]} anúncio${mapaMp[p.id][id] > 1 ? "s" : ""})`} className={`inline-flex h-5 min-w-[22px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${cls}`}>
                            {sigla}
                          </span>
                        ))}
                    </div>
                  </td>
                  <td className="td">
                    <PesoMedidas p={p} onSalvar={salvarCampos} />
                  </td>
                  <td className="td">
                    <div className="flex items-center gap-1.5">
                    <input
                      key={`pm${p.id}${p.promo_min_margin ?? ""}`}
                      className="input w-[64px] py-1"
                      inputMode="decimal"
                      placeholder="10"
                      defaultValue={p.promo_min_margin != null ? campo(Number(p.promo_min_margin)) : ""}
                      onBlur={(e) => {
                        const txt = e.target.value.trim();
                        const v = txt === "" ? null : num(txt);
                        if (v !== (p.promo_min_margin == null ? null : Number(p.promo_min_margin))) salvarPromo(p, { promo_min_margin: v });
                      }}
                    />
                    <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-500" title="Entrar sozinho nas promoções do Mercado Livre que dão a margem mínima deste SKU">
                      <input type="checkbox" checked={!!p.promo_auto} onChange={(e) => salvarPromo(p, { promo_auto: e.target.checked })} />
                      auto
                    </label>
                    </div>
                    {p.promo_min_margin != null && p.ml_preco != null && (
                      <div className="mt-1 text-xs leading-tight">
                        <div className="text-slate-500">vende a {brl(Number(p.ml_preco))}</div>
                        <div className="font-medium text-emerald-700">sobra {brl((Number(p.ml_preco) * Number(p.promo_min_margin)) / 100)}</div>
                      </div>
                    )}
                    <Link href={`/dashboard/calculadora?canal=mercado_livre&produto=${p.id}`} className="text-[11px] text-brand hover:underline">
                      Calcular
                    </Link>
                  </td>
                  <td className="td whitespace-nowrap">
                    <CelulaCanal margem={p.tiktok_margem} preco={p.tiktok_preco} config={p.tiktok_config} href={`/dashboard/calculadora?canal=tiktok_shop&produto=${p.id}`} />
                  </td>
                  <td className="td whitespace-nowrap">
                    <CelulaCanal margem={p.shopee_margem} preco={p.shopee_preco} config={p.shopee_config} href={`/dashboard/calculadora?canal=shopee&produto=${p.id}`} />
                  </td>
                  <td className="td whitespace-nowrap text-right">
                    {ehKit && (
                      <button onClick={() => { setKitAberto(kitAberto === p.id ? null : p.id); setKitBusca(""); }} className="mr-2 text-xs font-semibold text-brand hover:underline">
                        Composição{pecas.length ? ` (${pecas.length})` : ""}
                      </button>
                    )}
                    <button onClick={() => abrirHistorico(p)} className="mr-2 text-xs text-slate-500 hover:text-brand hover:underline">Histórico</button>
                    <button onClick={() => remover(p)} className="text-xs text-slate-400 hover:text-red-700 hover:underline">Excluir</button>
                  </td>
                </tr>
                {kitAberto === p.id && (
                  <tr className="bg-brand-light/30">
                    <td className="td" colSpan={mostraCreditos ? 13 : 12}>
                      <div className="space-y-3 py-2">
                        <p className="text-sm font-semibold">Composição do kit {p.sku}</p>
                        <p className="text-xs text-slate-600">Escolha os produtos e a quantidade de cada um que entram neste kit. O custo do kit é a soma e se atualiza sozinho sempre que o custo de uma peça mudar (cada mudança fica no Histórico).</p>
                        {pecas.length > 0 && (
                          <table className="text-sm">
                            <thead>
                              <tr className="text-left text-xs text-slate-500">
                                <th className="pr-6 font-medium">Peça</th>
                                <th className="pr-6 font-medium">Quantidade</th>
                                <th className="pr-6 text-right font-medium">Custo un.</th>
                                <th className="pr-6 text-right font-medium">Subtotal</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              {pecas.map((c) => {
                                const pc = prodPorId.get(c.component_id);
                                return (
                                  <tr key={c.id}>
                                    <td className="pr-6"><span className="font-mono text-xs">{pc?.sku}</span> · {pc?.name}</td>
                                    <td className="pr-6"><input key={`q${c.id}${c.quantity}`} className="input w-20 py-1" inputMode="decimal" defaultValue={campo(c.quantity)} onBlur={(e) => mudarQtdPeca(c, e.target.value)} /></td>
                                    <td className="pr-6 text-right">{brl(Number(pc?.cost_price ?? 0))}</td>
                                    <td className="pr-6 text-right font-medium">{brl(c.quantity * Number(pc?.cost_price ?? 0))}</td>
                                    <td><button onClick={() => removerPeca(c)} className="text-xs text-red-700 hover:underline">remover</button></td>
                                  </tr>
                                );
                              })}
                              <tr className="border-t border-slate-300">
                                <td className="pr-6 pt-1 font-semibold" colSpan={3}>Custo do kit</td>
                                <td className="pr-6 pt-1 text-right font-semibold">{brl(custoDoKit(p.id))}</td>
                                <td />
                              </tr>
                            </tbody>
                          </table>
                        )}
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="relative">
                            <label className="label">Adicionar peça</label>
                            <input className="input w-72 py-1" placeholder="Buscar SKU ou nome do produto" value={kitBusca} onChange={(e) => setKitBusca(e.target.value)} />
                            {kitBusca.trim() !== "" && (
                              <div className="absolute left-0 top-full z-30 mt-1 max-h-60 w-96 overflow-y-auto rounded-2xl bg-white p-1 shadow-card ring-1 ring-slate-200">
                                {produtos
                                  .filter((x) => x.id !== p.id && tipoDe(x) !== "kit" && `${x.sku} ${x.name}`.toLowerCase().includes(kitBusca.trim().toLowerCase()))
                                  .slice(0, 12)
                                  .map((x) => (
                                    <button key={x.id} type="button" className="block w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-slate-100" onClick={() => adicionarPeca(p, x)}>
                                      <span className="font-mono text-xs">{x.sku}</span> · {x.name} <span className="text-slate-400">· {brl(Number(x.cost_price))}</span>
                                    </button>
                                  ))}
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="label">Quantidade</label>
                            <input className="input w-20 py-1" inputMode="decimal" value={kitQtd} onChange={(e) => setKitQtd(e.target.value)} />
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
                {aberto && (
                  <tr className="bg-slate-50">
                    <td className="td" colSpan={mostraCreditos ? 13 : 12}>
                      <div className="space-y-2 py-1">
                        <p className="text-xs text-slate-600">
                          Histórico de custo. Cada venda usa o custo vigente na data dela. Ao alterar o custo acima, uma linha nova é criada com a data de hoje.
                        </p>
                        <table className="text-sm">
                          <tbody>
                            {hist.map((c) => (
                              <tr key={c.id}>
                                <td className="pr-6 font-mono text-xs">a partir de {new Date(c.valid_from).toLocaleDateString("pt-BR")}</td>
                                <td className="pr-6">{brl(Number(c.cost_price))}</td>
                                <td>
                                  <button onClick={() => removerCusto(c)} className="text-xs text-red-700 hover:underline">remover</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="flex flex-wrap items-end gap-2">
                          <div>
                            <label className="label">Valeu a partir de</label>
                            <input type="date" className="input py-1" value={histData} onChange={(e) => setHistData(e.target.value)} />
                          </div>
                          <div>
                            <label className="label">Custo un. (R$)</label>
                            <input className="input w-28 py-1" inputMode="decimal" value={histCusto} onChange={(e) => setHistCusto(e.target.value)} />
                          </div>
                          <button className="btn-ghost" onClick={() => adicionarCusto(p)}>Adicionar custo antigo</button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {visiveis.length > 0 && controlesPagina}
      </>
      )}
      <p className="text-xs text-slate-500">Altere custo ou estoque direto na tabela; ao sair do campo, o valor é salvo. Mudar o custo vale só para as vendas daqui para frente: as vendas antigas guardam o custo da época. O botão Histórico mostra cada custo e a data em que passou a valer.</p>
      {familiaPainel && (
        <PainelFamilia
          nome={familiaPainel}
          filhos={produtos.filter((x) => x.grupo === familiaPainel)}
          empresas={empresas}
          onFechar={() => setFamiliaPainel(null)}
          onAtualizado={carregar}
          onVerProdutos={() => {
            setGrupoFiltro(familiaPainel);
            setAba("todos");
            setFamiliaPainel(null);
          }}
        />
      )}
      {produtoAberto &&
        (() => {
          const p = produtos.find((x) => x.id === produtoAberto);
          if (!p) return null;
          const pecas =
            tipoDe(p) === "kit"
              ? (componentes[p.id] ?? []).map((c) => {
                  const peca = produtos.find((x) => x.id === c.component_id);
                  return { id: c.id, nome: peca?.name ?? "Peça removida do armazém", sku: peca?.sku ?? "", qtd: Number(c.quantity) || 1, custo: Number(peca?.cost_price) || 0 };
                })
              : null;
          const lista = (anunciosDoProduto[p.id] ?? []).map((l) => {
            const mp = MARKETPLACES[l.marketplace_id];
            const a = analisarAnuncio(l, p, empresas.find((c) => c.id === l.company_id) ?? empresas[0] ?? null, { pct: 12, fixo: 6 });
            return {
              id: l.id,
              canal: mp?.nome ?? l.marketplace_id,
              canalCls: mp?.cls ?? "bg-slate-200 text-slate-700",
              conta: (l.ml_user_id && nomesContas[`${l.marketplace_id}:${l.ml_user_id}`]) || (l.ml_user_id ? `Conta ${l.ml_user_id}` : "Conta não identificada"),
              titulo: l.title || "Anúncio sem título",
              preco: Number(l.price) || 0,
              status: STATUS_ANUNCIO[String(l.status ?? "").toLowerCase()] ?? null,
              link: linkDoAnuncio(l),
              foto: l.thumbnail ? l.thumbnail.replace(/^http:\/\//, "https://") : null,
              lucro: a ? a.lucro : null,
              margem: a ? a.margem : null,
            };
          });
          return (
            <PainelProduto
              onAbrirFamilia={(nome) => {
                setProdutoAberto(null);
                setFamiliaPainel(nome);
              }}
              produto={p}
              empresa={empresas.find((c) => c.id === p.company_id) ?? null}
              pecas={pecas}
              anuncios={lista}
              onFechar={() => setProdutoAberto(null)}
            />
          );
        })()}
    </div>
  );
}

// Margem e preço de venda de um canal (ou um traço enquanto não foi salvo).
function CelulaCanal({ margem, preco, config, href }: { margem?: number | null; preco?: number | null; config?: Record<string, unknown> | null; href?: string }) {
  if (margem == null) {
    return href ? (
      <Link href={href} className="text-[11px] text-brand hover:underline">
        Calcular
      </Link>
    ) : (
      <span className="text-slate-400">—</span>
    );
  }
  return (
    <div className="leading-tight">
      <div className="text-[13px] font-semibold">{campo(Number(margem))}%</div>
      {preco != null && <div className="text-[11px] text-slate-500">vende a {brl(Number(preco))}</div>}
      {preco != null && <div className="text-[11px] font-medium text-emerald-700">sobra {brl((Number(preco) * Number(margem)) / 100)}</div>}
      {config?.usarAds === true ? (
        <div className="text-[11px] text-cyan-700">com ads: ROAS {String(config.roas ?? "")} · afiliado {String(config.afiliado ?? "")}%</div>
      ) : config ? (
        <div className="text-[11px] text-slate-400">sem ads</div>
      ) : null}
      {href && (
        <Link href={href} className="text-[11px] text-brand hover:underline">
          Editar
        </Link>
      )}
    </div>
  );
}

// Peso real e as 3 medidas, editáveis na linha; mostra o peso cúbico e o faturável (o maior dos dois).
function PesoMedidas({ p, onSalvar }: { p: Product; onSalvar: (p: Product, alteracao: Record<string, number | null>) => void }) {
  const m = medidasDoProduto(p);
  const campos: [string, keyof typeof m, string, string][] = [
    ["peso_kg", "pesoKg", "kg", "Peso (kg)"],
    ["comprimento_cm", "comprimentoCm", "C", "Comprimento (cm)"],
    ["largura_cm", "larguraCm", "L", "Largura (cm)"],
    ["altura_cm", "alturaCm", "A", "Altura (cm)"],
  ];
  const cubico = pesoCubicoKg(m);
  return (
    <div className="leading-tight">
      <div className="flex gap-1">
        {campos.map(([coluna, chave, ph, titulo]) => (
          <input
            key={`${p.id}${coluna}${m[chave]}`}
            className="input w-14 px-1.5 py-1 text-center text-xs"
            inputMode="decimal"
            placeholder={ph}
            title={titulo}
            defaultValue={m[chave] > 0 ? campo(m[chave]) : ""}
            onBlur={(e) => {
              const txt = e.target.value.trim();
              const v = txt === "" ? null : num(txt);
              if (v !== (m[chave] > 0 ? m[chave] : null)) onSalvar(p, { [coluna]: v });
            }}
          />
        ))}
      </div>
      {cubico > 0 && (
        <div className="mt-1 text-[11px] text-slate-500">
          cúbico {campo(Math.round(cubico * 1000) / 1000)} kg · fatura {campo(Math.round(pesoFaturavelKg(m) * 1000) / 1000)} kg
        </div>
      )}
    </div>
  );
}
