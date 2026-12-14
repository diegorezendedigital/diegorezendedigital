"use client";

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { sincronizarVendas } from "@/lib/sincronizar";
import MarcaMP from "@/components/MarcaMP";
import FaixaMarketplaces from "@/components/FaixaMarketplaces";
import { filtrarPorCusto, passaBusca, totaisPorMarketplace } from "@/lib/pedidos-filtros";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";
import { diaBrasilia, lerCriador, rotuloCriador } from "@/lib/criador";
import { Sale, brl, mensagemErro, pct } from "@/lib/types";

type Linha = {
  id: string;
  data: string;
  pedido: string;
  pack: string;
  produto: string;
  qtd: number;
  sku: string;
  uf: string;
  contaId: string;
  preco: number;
  comissao: number;
  comissaoPadrao: number; // comissão percentual padrão da faixa de preço (Shopee)
  taxaFixa: number; // parte fixa (R$) da tarifa, quando o marketplace informa (Shopee)
  afiliado: number; // parte da comissão que foi para o afiliado/criador (R$)
  afiliadoPct: number; // % do afiliado sobre a venda, quando informado
  origem: string; // live | video | vitrine | anuncio | afiliado (vazio = não informado)
  criador: string; // @ do criador
  mp: string;
  frete: number;
  freteComprador: number;
  impostos: number;
  custo: number;
  sobra: number;
  margem: number; // sobre o preço de venda
  manual: boolean;
  roi: number | null; // sobre o custo (investimento)
};

type Chave = "preco" | "comissao" | "afiliado" | "frete" | "freteComprador" | "impostos" | "custo" | "sobra";

// Ordenação da tabela: clique no título da coluna (1º clique: maior → menor; 2º: menor → maior; 3º: volta ao normal)
type ColOrdem = "data" | "produto" | "sku" | "uf" | "preco" | "repasse" | "comissao" | "afiliado" | "frete" | "freteComprador" | "impostos" | "custo" | "sobra" | "margem" | "roi";
type Ordem = { col: ColOrdem; dir: "asc" | "desc" };
const ORDEM_PADRAO: Ordem = { col: "data", dir: "desc" };
const CANAL_SHOPEE = CANAIS.find((c) => c.id === "shopee")!;
// Comissão percentual padrão da Shopee para o preço do item (a tabela por faixa de preço)
const comissaoPadraoShopee = (preco: number, qtd: number) => (preco * faixaDoPreco(CANAL_SHOPEE, preco / Math.max(qtd, 1)).comissao) / 100;
const CANAL_TIKTOK = CANAIS.find((c) => c.id === "tiktok_shop")!;
// Comissão percentual padrão da TikTok Shop (faixa de preço + programa de frete grátis)
const comissaoPadraoTikTok = (preco: number, qtd: number) => (preco * (faixaDoPreco(CANAL_TIKTOK, preco / Math.max(qtd, 1)).comissao + (CANAL_TIKTOK.extraPct ?? 0))) / 100;
const NOME_MP: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };
const COLUNAS_TEXTO = new Set<ColOrdem>(["produto", "sku", "uf"]);
const NOME_COLUNA: Record<ColOrdem, string> = {
  data: "data do pedido",
  produto: "produto",
  sku: "SKU",
  uf: "UF",
  preco: "venda",
  repasse: "repasse",
  comissao: "comissão",
  afiliado: "comissão do afiliado",
  frete: "frete",
  freteComprador: "frete do comprador",
  impostos: "impostos",
  custo: "custo",
  sobra: "sobrou",
  margem: "margem de contribuição",
  roi: "ROI",
};
const sentido = (o: Ordem) =>
  o.col === "data" ? (o.dir === "desc" ? "mais recentes primeiro" : "mais antigos primeiro") : COLUNAS_TEXTO.has(o.col) ? (o.dir === "asc" ? "A → Z" : "Z → A") : o.dir === "desc" ? "maior para o menor" : "menor para o maior";
const ORIGENS_VENDA: Record<string, string> = { live: "LIVE", video: "Vídeo", vitrine: "Vitrine", anuncio: "Anúncio", afiliado: "Afiliado", amostra: "Amostra" };
// Filtro de origem: "afiliado" pega tudo que teve comissão de afiliado ou criador identificado
const passaOrigem = (l: { origem: string; afiliado: number; criador: string }, f: string) =>
  f === "todas" || (f === "loja" ? l.afiliado <= 0 && !l.criador && !l.origem : f === "afiliado" ? l.afiliado > 0 || !!l.criador : l.origem === f);
const soma = (l: Linha[], k: Chave) => l.reduce((a, x) => a + x[k], 0);

// Datas no horário de Brasília
const hojeBR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const somarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00-03:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
};
const primeiroDoMes = () => `${hojeBR().slice(0, 8)}01`;

const MP_ESTILO: Record<string, { sigla: string; cls: string }> = {
  "Mercado Livre": { sigla: "ML", cls: "bg-[#FFE600] text-[#333]" },
  Shopee: { sigla: "SH", cls: "bg-[#EE4D2D] text-white" },
  "TikTok Shop": { sigla: "TT", cls: "bg-[#111] text-white" },
};

const ID_MP: Record<string, string> = { "Mercado Livre": "mercado_livre", Shopee: "shopee", "TikTok Shop": "tiktok_shop" };

// Caixa de seleção da loja, com as lojas agrupadas por marketplace
// Caixa de seleção de lojas: marque uma ou várias; nenhuma marcada = todas
function SeletorLoja({ lojas, valor, onChange, rotulo = "Loja", textoTodas = "Todas as lojas", direita = false }: { lojas: { id: string; nome: string; mp: string }[]; valor: string[]; onChange: (ids: string[]) => void; rotulo?: string; textoTodas?: string; direita?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  const marcadas = lojas.filter((l) => valor.includes(l.id));
  const alternar = (ids: string[], ligar: boolean) => {
    const novo = new Set(valor);
    ids.forEach((id) => (ligar ? novo.add(id) : novo.delete(id)));
    // Todas marcadas é o mesmo que "todas as lojas"
    onChange(novo.size === lojas.length ? [] : Array.from(novo));
  };
  const mpsMarcados = Array.from(new Set(marcadas.map((l) => l.mp)));
  const linha = "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-slate-50";
  return (
    <div className="relative" ref={ref}>
      <label className="label">{rotulo}</label>
      <button type="button" onClick={() => setAberto(!aberto)} aria-haspopup="listbox" aria-expanded={aberto} className="input flex h-[38px] w-60 items-center justify-between gap-2 py-0 text-left">
        <span className="flex min-w-0 items-center gap-2">
          {mpsMarcados.map((mp) => <MarcaMP key={mp} mp={ID_MP[mp] ?? "mercado_livre"} />)}
          <span className="truncate">{marcadas.length === 0 ? textoTodas : marcadas.length === 1 ? marcadas[0].nome : `${marcadas.length} lojas`}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-slate-400 transition-transform ${aberto ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {aberto && (
        <div role="listbox" aria-multiselectable="true" className={`absolute ${direita ? "right-0" : "left-0"} top-full z-40 mt-1 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl`}>
          <label className={`${linha} ${valor.length === 0 ? "bg-brand-light font-semibold text-brand" : ""}`}>
            <input type="checkbox" checked={valor.length === 0} onChange={() => onChange([])} />
            {textoTodas}
          </label>
          {["Mercado Livre", "Shopee", "TikTok Shop"].map((mp) => {
            const doMp = lojas.filter((x) => x.mp === mp);
            if (doMp.length === 0) return null;
            const ids = doMp.map((x) => x.id);
            const qtd = ids.filter((id) => valor.includes(id)).length;
            return (
              <div key={mp} className="mt-1.5 border-t border-slate-100 pt-1.5">
                <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 hover:text-slate-600" title={`Marcar todas as lojas ${mp}`}>
                  <input type="checkbox" checked={qtd === ids.length} ref={(el) => { if (el) el.indeterminate = qtd > 0 && qtd < ids.length; }} onChange={(e) => alternar(ids, e.target.checked)} />
                  <MarcaMP mp={ID_MP[mp] ?? "mercado_livre"} tamanho={16} />
                  {mp}
                </label>
                {doMp.map((l) => {
                  const on = valor.includes(l.id);
                  return (
                    <label key={l.id} className={`${linha} pl-7 ${on ? "font-semibold text-brand" : ""}`}>
                      <input type="checkbox" checked={on} onChange={(e) => alternar([l.id], e.target.checked)} />
                      <span className="truncate">{l.nome}</span>
                    </label>
                  );
                })}
              </div>
            );
          })}
          <div className="mt-1.5 flex justify-end border-t border-slate-100 pt-1.5">
            <button type="button" className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-light" onClick={() => setAberto(false)}>Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Janela para escolher quais lojas entram: marcar o marketplace marca todas as lojas dele
function ModalLojas({ titulo, lojas, onClose, onConfirmar }: { titulo: string; lojas: { id: string; nome: string; mp: string }[]; onClose: () => void; onConfirmar: (ids: string[]) => void }) {
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set(lojas.map((l) => l.id)));
  const grupos = ["Mercado Livre", "Shopee", "TikTok Shop"].map((mp) => ({ mp, itens: lojas.filter((l) => l.mp === mp) })).filter((g) => g.itens.length > 0);
  const todas = lojas.length > 0 && marcadas.size === lojas.length;
  const alternar = (ids: string[], ligar: boolean) =>
    setMarcadas((atual) => {
      const novo = new Set(atual);
      ids.forEach((id) => (ligar ? novo.add(id) : novo.delete(id)));
      return novo;
    });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const caixa = "h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#4F46E5]";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-900">{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-xl leading-none text-slate-400 hover:text-slate-700">×</button>
        </div>
        <div className="px-5 py-4">
          <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-800">
            <input type="checkbox" className={caixa} checked={todas} onChange={(e) => alternar(lojas.map((l) => l.id), e.target.checked)} />
            Selecionar todas as lojas
          </label>
          {grupos.map((g) => {
            const ids = g.itens.map((l) => l.id);
            const qtd = ids.filter((id) => marcadas.has(id)).length;
            return (
              <div key={g.mp} className="mt-4 flex flex-wrap items-start gap-x-8 gap-y-2 border-t border-slate-100 pt-4">
                <label className="flex w-40 cursor-pointer items-center gap-3 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    className={caixa}
                    checked={qtd === ids.length}
                    ref={(el) => {
                      if (el) el.indeterminate = qtd > 0 && qtd < ids.length;
                    }}
                    onChange={(e) => alternar(ids, e.target.checked)}
                  />
                  {g.mp}
                </label>
                <div className="flex flex-1 flex-wrap gap-x-6 gap-y-2">
                  {g.itens.map((l) => (
                    <label key={l.id} className="flex min-w-[150px] cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                      <input type="checkbox" className={caixa} checked={marcadas.has(l.id)} onChange={(e) => alternar([l.id], e.target.checked)} />
                      <span className="max-w-[200px] truncate" title={l.nome}>{l.nome}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn" disabled={marcadas.size === 0} onClick={() => onConfirmar(todas ? [] : Array.from(marcadas))}>Sincronizar</button>
        </div>
      </div>
    </div>
  );
}

export default function PedidosPage() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [lojas, setLojas] = useState<{ id: string; nome: string; mp: string }[]>([]);
  const [erro, setErro] = useState("");
  const [de, setDe] = useState(hojeBR());
  const [ate, setAte] = useState(hojeBR());
  const [busca, setBusca] = useState("");
  const [buscaAtiva, setBuscaAtiva] = useState("");
  // Loja (conta do Mercado Livre) escolhida: "" = todas juntas. A escolha fica lembrada neste navegador.
  const [lojaSel, setLojaSel] = useState<string[]>([]);
  // Marketplace escolhido na faixa de cima (mercado_livre, shopee, tiktok_shop): null = todos. Vale no lugar da escolha de lojas.
  const [mpSel, setMpSel] = useState<string | null>(null);
  // Filtro de status do pedido: todos, com custo, sem custo ou negativos (prejuízo)
  const [filtroCusto, setFiltroCusto] = useState<"todos" | "com" | "sem" | "negativos">("todos");
  const soSemCusto = filtroCusto === "sem";
  const soNegativos = filtroCusto === "negativos";
  const [filtroOrigem, setFiltroOrigem] = useState<"todas" | "loja" | "afiliado" | "live" | "video" | "anuncio" | "amostra">("todas");
  const setSoSemCusto = (v: boolean) => setFiltroCusto(v ? "sem" : "todos");
  const setSoNegativos = (v: boolean) => setFiltroCusto(v ? "negativos" : "todos");
  // Link da tela inicial: /dashboard/pedidos?negativos=1&de=AAAA-MM-DD&ate=AAAA-MM-DD
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ok = (x: string | null) => !!x && /^\d{4}-\d{2}-\d{2}$/.test(x);
    if (ok(q.get("de"))) setDe(q.get("de")!);
    if (ok(q.get("ate"))) setAte(q.get("ate")!);
    if (q.get("negativos") === "1") setSoNegativos(true);
  }, []);
  // Lojas = contas do Mercado Livre conectadas (a tabela de conexões é protegida: vem pela API)
  useEffect(() => {
    // Mercado Livre e Shopee carregam juntas, para uma não apagar a outra
    const ml = apiFetch<{ accounts: { ml_user_id: string; nickname: string | null; store_name?: string | null }[] }>("/api/ml/accounts")
      .then((r) => r.accounts.map((c) => ({ id: String(c.ml_user_id), nome: c.store_name || c.nickname || String(c.ml_user_id), mp: "Mercado Livre" })))
      .catch(() => [] as { id: string; nome: string; mp: string }[]);
    const sh = apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/shopee/accounts")
      .then((r) => (r.accounts ?? []).map((c) => ({ id: String(c.shop_id), nome: c.store_name || c.shop_name || String(c.shop_id), mp: "Shopee" })))
      .catch(() => [] as { id: string; nome: string; mp: string }[]);
    const tt = apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/tiktok/accounts")
      .then((r) => (r.accounts ?? []).map((c) => ({ id: String(c.shop_id), nome: c.store_name || c.shop_name || String(c.shop_id), mp: "TikTok Shop" })))
      .catch(() => [] as { id: string; nome: string; mp: string }[]);
    Promise.all([ml, sh, tt]).then(([a, b, c]) => setLojas([a, b, c].flatMap((l) => l.sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR")))));
  }, []);
  const nomeLoja = (id: string) => lojas.find((x) => x.id === id)?.nome ?? "";
  useEffect(() => {
    try {
      setLojaSel((localStorage.getItem("pedidos.loja") || "").split(",").filter(Boolean));
    } catch {
      /* navegador sem armazenamento */
    }
  }, []);
  const escolherLoja = (ids: string[]) => {
    setMpSel(null); // escolher lojas à mão desliga o atalho do marketplace
    setLojaSel(ids);
    try {
      localStorage.setItem("pedidos.loja", ids.join(","));
    } catch {
      /* ignora */
    }
  };
  // Clique na faixa de marketplaces: mostra só ele (todas as lojas dele); clicar de novo volta a mostrar tudo.
  // A escolha de lojas salva neste navegador não é apagada: ela volta ao reabrir a tela.
  const escolherMarketplace = (id: string) => {
    setMpSel((atual) => (atual === id ? null : id));
    setLojaSel([]);
  };
  // Pesquisa em todas as datas: espera a pessoa parar de digitar.
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca.trim().replace(/[,()%*]/g, " ").trim()), 400);
    return () => clearTimeout(t);
  }, [busca]);
  const [ordem, setOrdem] = useState<Ordem>(ORDEM_PADRAO);
  useEffect(() => {
    try {
      const salva = JSON.parse(localStorage.getItem("pedidos.ordem") || "null") as Ordem | null;
      if (salva && salva.col in NOME_COLUNA && (salva.dir === "asc" || salva.dir === "desc")) setOrdem(salva);
    } catch {
      /* sem armazenamento local: ordem normal */
    }
  }, []);
  function ordenarPor(col: ColOrdem) {
    setOrdem((o) => {
      const primeira: Ordem["dir"] = COLUNAS_TEXTO.has(col) ? "asc" : "desc";
      const nova: Ordem = o.col !== col ? { col, dir: primeira } : o.dir === primeira ? { col, dir: primeira === "desc" ? "asc" : "desc" } : ORDEM_PADRAO;
      try {
        localStorage.setItem("pedidos.ordem", JSON.stringify(nova));
      } catch {
        /* ignora */
      }
      return nova;
    });
  }
  function ordemNormal() {
    setOrdem(ORDEM_PADRAO);
    try {
      localStorage.removeItem("pedidos.ordem");
    } catch {
      /* ignora */
    }
  }
  const [reprocessando, setReprocessando] = useState(false);
  const [modalLojas, setModalLojas] = useState<null | "pedidos" | "custos" | "sem_custo">(null);
  // Sondagem: procura a nota fiscal (chave/valor) nos pedidos de amostra da TikTok
  const [sondaNota, setSondaNota] = useState<{ rodando: boolean; texto: string }>({ rodando: false, texto: "" });
  async function sondarNotaAmostra() {
    setSondaNota({ rodando: true, texto: "" });
    try {
      const { accounts } = await apiFetch<{ accounts: { shop_id: string; shop_name: string | null }[] }>("/api/tiktok/accounts");
      const partes: string[] = [];
      for (const c of accounts ?? []) {
        const r = await apiFetch<unknown>("/api/tiktok/pedidos/amostra-sonda", { method: "POST", body: JSON.stringify({ shop_id: c.shop_id, days: 30 }) });
        partes.push(`### ${c.shop_name ?? c.shop_id}\n${JSON.stringify(r, null, 2)}`);
      }
      setSondaNota({ rodando: false, texto: partes.join("\n\n") || "Nenhuma loja da TikTok conectada." });
    } catch (e) {
      setSondaNota({ rodando: false, texto: `Erro: ${mensagemErro(e)}` });
    }
  }
  const [reprocessandoCustos, setReprocessandoCustos] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [fracaoProg, setFracaoProg] = useState<number | null>(null);
  const [aviso, setAviso] = useState("");
  type DetSC = { pedido: string; produto: string; sku: string | null; qtd: number; custo?: number; motivo?: string };
  const [resumoSC, setResumoSC] = useState<null | { analisadas: number; atualizadas: DetSC[]; continuam: DetSC[]; jaTinham: number; manuais: number; ligados: number; falhas: number; erroGravar: string | null; inicio: number; fim: number }>(null);
  const [verSC, setVerSC] = useState<"atualizadas" | "continuam" | null>("continuam");
  const [editId, setEditId] = useState<string | null>(null);
  const [custoManual, setCustoManual] = useState("");
  const [senha, setSenha] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function reprocessar(lojaIds: string[]) {
    setErro("");
    setAviso("");
    setReprocessando(true);
    try {
      const dias = Math.min(90, Math.max(1, Math.ceil((Date.now() - new Date(`${de}T00:00:00-03:00`).getTime()) / 86400000) + 1));
      const r = await sincronizarVendas(dias, (t, f) => { setProgresso(t); if (f != null) setFracaoProg(f); }, lojaIds);
      if (r.contas === 0) setErro("Nenhuma loja conectada (Mercado Livre, Shopee ou TikTok Shop). Conecte em Integrações.");
      else {
        const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
        const inicio = fmt(new Date(Date.now() - (dias - 1) * 86400000));
        const fim = fmt(new Date());
        const periodo = inicio === fim ? `de ${fim}` : `de ${inicio} a ${fim}`;
        const MPN = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" } as const;
        const porLoja = r.lojas.map((l) => `${l.nome} (${MPN[l.mp]}): ${l.vendas}`).join(" · ");
        setAviso(`Pedidos reprocessados ${periodo} · ${r.vendas} vendas novas ou completadas${porLoja ? ` — ${porLoja}` : ""}. O custo de vendas que já tinham custo não foi alterado.`);
        if (r.avisos.length) setErro(r.avisos.join(" · "));
      }
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setReprocessando(false);
      setProgresso("");
      setFracaoProg(null);
    }
  }

  // Sem custo: roda o período em partes para mostrar o progresso e junta o resultado de cada parte
  async function reprocessarSemCusto(lojaIds: string[]) {
    setErro("");
    setAviso("");
    setResumoSC(null);
    setReprocessandoCustos(true);
    const inicio = Date.now();
    try {
      const DIA = 86400000;
      const t0 = new Date(`${de}T12:00:00-03:00`).getTime();
      const t1 = new Date(`${ate}T12:00:00-03:00`).getTime();
      const dias = Math.max(1, Math.round((t1 - t0) / DIA) + 1);
      const passo = Math.max(1, Math.ceil(dias / 25));
      const iso = (t: number) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
      const br = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
      const acc = { analisadas: 0, atualizadas: [] as DetSC[], continuam: [] as DetSC[], jaTinham: 0, manuais: 0, ligados: 0, falhas: 0, erroGravar: null as string | null };
      setFracaoProg(0);
      for (let d = 0; d < dias; d += passo) {
        const a = iso(t0 + d * DIA);
        const b = iso(t0 + Math.min(dias - 1, d + passo - 1) * DIA);
        setProgresso(`Analisando ${a === b ? br(a) : `${br(a)} a ${br(b)}`} · ${acc.atualizadas.length} receberam custo · ${acc.continuam.length} continuam sem`);
        let parcial = true;
        for (let tentativa = 0; parcial && tentativa < 5; tentativa++) {
          const r = await apiFetch<{ analisadas: number; reprocessadas: number; mantidas: number; manuais: number; parcial: boolean; anunciosLigados?: number; falhas?: number; erroGravar?: string | null; atualizadas?: DetSC[]; continuam?: DetSC[] }>("/api/vendas/reprocessar-custos", {
            method: "POST",
            body: JSON.stringify({ de: a, ate: b, lojas: lojaIds, modo: "sem_custo_atual" }),
          });
          parcial = r.parcial;
          acc.atualizadas.push(...(r.atualizadas ?? []));
          acc.ligados += r.anunciosLigados ?? 0;
          acc.falhas += r.falhas ?? 0;
          acc.erroGravar ??= r.erroGravar ?? null;
          if (!parcial) {
            acc.analisadas += r.analisadas;
            acc.jaTinham += r.mantidas;
            acc.manuais += r.manuais;
            acc.continuam.push(...(r.continuam ?? []));
          }
        }
        setFracaoProg(Math.min(1, (d + passo) / dias));
      }
      setResumoSC({ ...acc, inicio, fim: Date.now() });
      setVerSC(acc.continuam.length ? "continuam" : "atualizadas");
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setReprocessandoCustos(false);
      setProgresso("");
      setFracaoProg(null);
    }
  }

  async function reprocessarCustos(lojaIds: string[], semCusto = false) {
    setErro("");
    setAviso("");
    setReprocessandoCustos(true);
    try {
      const r = await apiFetch<{ analisadas: number; reprocessadas: number; mantidas: number; manuais: number; semCusto: number; parcial: boolean; anunciosLigados?: number; falhas?: number; erroGravar?: string | null }>("/api/vendas/reprocessar-custos", {
        method: "POST",
        body: JSON.stringify({ de, ate, lojas: lojaIds, ...(semCusto ? { modo: "sem_custo_atual" } : {}) }),
      });
      if (semCusto) {
        setAviso(
          `Vendas sem custo no período: ${r.reprocessadas} receberam o custo atual do produto. ` +
            (r.semCusto > 0 ? `${r.semCusto} continuam sem custo (produto não ligado ou sem custo no armazém). ` : "") +
            `${r.mantidas} já tinham custo e não mudaram.` +
            (r.parcial ? " A rodada foi parcial; clique de novo para continuar." : "")
        );
        await carregar();
        return;
      }
      setAviso(
        `Custos reprocessados no período: ${r.reprocessadas} de ${r.analisadas} vendas atualizadas com o custo da data da venda. ` +
          (r.anunciosLigados ? `${r.anunciosLigados} anúncio(s) sem produto foram ligados ao armazém pelo SKU. ` : "") +
          (r.falhas ? `${r.falhas} venda(s) não puderam ser gravadas${r.erroGravar ? ` (${r.erroGravar})` : ""}. ` : "") +
          `${r.mantidas} já estavam corretas ou não têm custo cadastrado na data, ${r.manuais} com custo manual (não mudam)` +
          (r.semCusto > 0 ? `, ${r.semCusto} continuam sem custo (sem produto ligado ou sem custo cadastrado).` : ".") +
          (r.parcial ? " A rodada foi parcial; clique de novo para continuar." : "")
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setReprocessandoCustos(false);
    }
  }

  async function salvarCusto(l: Linha) {
    setErro("");
    const unit = Number(custoManual.replace(/\./g, "").replace(",", "."));
    if (!(unit > 0)) {
      setErro("Informe o custo de 1 unidade (maior que zero).");
      return;
    }
    // O campo pede o custo de UMA peça; a venda guarda o custo total (peça × quantidade)
    const v = Math.round(unit * Math.max(1, l.qtd) * 100) / 100;
    setSalvando(true);
    try {
      const r = await apiFetch<{ produto?: string; sku?: string | null; editado?: boolean }>("/api/vendas/custo", { method: "POST", body: JSON.stringify({ sale_id: l.id, custo: v, senha }) });
      setAviso(
        r.editado
          ? "Custo da venda alterado. O custo do produto no armazém não foi mexido."
          : r.produto === "sim"
          ? `Custo salvo na venda e também no produto ${r.sku ?? ""} do armazém.`
          : r.produto === "ja_tinha_custo"
          ? `Custo salvo na venda. O produto ${r.sku ?? ""} já tinha custo no armazém, então ele não foi alterado.`
          : "Custo salvo na venda. Não achei produto do armazém ligado a ela (ligue em Anúncios Marketplace para atualizar o custo do produto)."
      );
      setEditId(null);
      setCustoManual("");
      setSenha("");
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setSalvando(false);
    }
  }

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const inicio = new Date(`${de}T00:00:00-03:00`).toISOString();
      const fim = new Date(`${ate}T23:59:59.999-03:00`).toISOString();
      if (!buscaAtiva && inicio > fim) {
        setErro("A data inicial é depois da final.");
        setLinhas([]);
        return;
      }
      // O banco devolve no máximo 1000 linhas por consulta: busca em blocos.
      const vendas: Sale[] = [];
      for (let de0 = 0; de0 < 20000; de0 += 1000) {
        let consulta = supabase.from("sales").select("*");
        consulta = buscaAtiva
          ? consulta.or(`order_number.ilike.%${buscaAtiva}%,pack_id.ilike.%${buscaAtiva}%,title.ilike.%${buscaAtiva}%,sku.ilike.%${buscaAtiva}%,external_id.ilike.%${buscaAtiva}%,buyer_state.ilike.${buscaAtiva}`)
          : consulta.gte("sold_at", inicio).lte("sold_at", fim);
        const r = await consulta.order("sold_at", { ascending: false }).range(de0, de0 + 999);
        if (r.error) throw new Error(r.error.message);
        vendas.push(...((r.data ?? []) as Sale[]));
        if ((r.data ?? []).length < 1000) break;
      }
      const [a, pr] = await Promise.all([
        supabase.from("listings").select("id, title, ml_user_id"),
        supabase.from("products").select("id, sku"),
      ]);
      const titulos = new Map<string, string>((a.data ?? []).map((x: { id: string; title: string }) => [x.id, x.title]));
      const skus = new Map<string, string>((pr.data ?? []).map((x: { id: string; sku: string }) => [x.id, x.sku]));
      // Venda antiga sem a conta gravada: usa a conta do anúncio
      const contaDoAnuncio = new Map<string, string>((a.data ?? []).filter((x: { ml_user_id?: string | null }) => x.ml_user_id).map((x: { id: string; ml_user_id: string }) => [x.id, x.ml_user_id]));
      setLinhas(
        vendas.map((s) => {
          const preco = Number(s.sale_price) || 0;
          const custo = Number(s.cost_price) || 0;
          const sobra = Number(s.profit) || 0;
          return {
            id: s.id,
            data: s.sold_at,
            pack: s.pack_id || "",
            pedido: s.order_number || (s.external_id ?? "").split(":")[0] || "—",
            produto: s.title || (s.listing_id && titulos.get(s.listing_id)) || "—",
            qtd: Math.max(Number(s.quantity) || 1, 1),
            sku: s.sku || (s.product_id && skus.get(s.product_id)) || "",
            uf: s.buyer_state || "—",
            contaId: s.ml_user_id || (s.listing_id && contaDoAnuncio.get(s.listing_id)) || "",
            preco,
            comissao: Number(s.fees_total) || 0,
            taxaFixa: Number(s.fees_fixed) || 0,
            afiliado: Number(s.affiliate_fee) || 0,
            afiliadoPct: Number(s.affiliate_percent) || 0,
            origem: s.sale_origin || "",
            criador: s.affiliate_handle || "",
            comissaoPadrao: s.marketplace_id === "shopee" ? comissaoPadraoShopee(preco, Number(s.quantity) || 1) : s.marketplace_id === "tiktok_shop" ? comissaoPadraoTikTok(preco, Number(s.quantity) || 1) : 0,
            mp: s.marketplace_id || "mercado_livre",
            frete: Number(s.shipping_cost) || 0,
            freteComprador: Number(s.buyer_shipping) || 0,
            impostos: Number(s.tax_amount) || 0,
            custo,
            sobra,
            manual: !!s.cost_manual,
            margem: preco > 0 ? (sobra / preco) * 100 : 0,
            roi: custo > 0 ? (sobra / custo) * 100 : null,
          };
        })
      );
    } catch (e) {
      setErro(mensagemErro(e));
      setLinhas([]);
    }
  }, [de, ate, buscaAtiva]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Atualização automática: enquanto a aba estiver aberta e visível, busca os pedidos de hoje a cada 5 minutos.
  const [autoLigado, setAutoLigado] = useState(true);
  const [ultimaAuto, setUltimaAuto] = useState<Date | null>(null);
  const [rodandoAuto, setRodandoAuto] = useState(false);
  const ocupadoRef = useRef(false);
  ocupadoRef.current = reprocessando || reprocessandoCustos || rodandoAuto;
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;
  useEffect(() => {
    try { setAutoLigado(localStorage.getItem("pedidos_auto") !== "0"); } catch { /* sem armazenamento */ }
  }, []);
  // Rodada automática: busca os pedidos novos nos marketplaces, completa o custo dos que ficaram sem custo e recarrega a lista.
  // Roda sozinha assim que a tela abre (últimos 3 dias) e depois a cada 3 minutos enquanto a aba estiver visível.
  const rodadaAuto = useCallback(async (dias: number) => {
    if (ocupadoRef.current) return;
    setRodandoAuto(true);
    ocupadoRef.current = true;
    try {
      await sincronizarVendas(dias, () => {});
      const iso = (t: number) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
      const ate = iso(Date.now());
      const de = iso(Date.now() - (dias - 1) * 86400000);
      try {
        for (let i = 0; i < 3; i++) {
          const r = await apiFetch<{ parcial: boolean }>("/api/vendas/reprocessar-custos", { method: "POST", body: JSON.stringify({ de, ate, lojas: [], modo: "sem_custo_atual" }) });
          if (!r.parcial) break;
        }
      } catch {
        /* sem custo a completar agora: segue */
      }
      setUltimaAuto(new Date());
      await carregarRef.current();
    } catch {
      /* falha silenciosa: tenta de novo na próxima rodada */
    } finally {
      ocupadoRef.current = false;
      setRodandoAuto(false);
    }
  }, []);
  useEffect(() => {
    void rodadaAuto(3);
  }, [rodadaAuto]);
  useEffect(() => {
    if (!autoLigado) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void rodadaAuto(1);
    }, 3 * 60 * 1000);
    return () => clearInterval(t);
  }, [autoLigado, rodadaAuto]);

  const baseFiltrada = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (linhas ?? []).filter((l) => (!mpSel || l.mp === mpSel) && (lojaSel.length === 0 || lojaSel.includes(l.contaId)) && passaBusca(l, q) && passaOrigem(l, filtroOrigem));
  }, [linhas, busca, lojaSel, mpSel, filtroOrigem]);
  // Pedidos (um pedido pode ter vários itens) que ainda têm alguma venda sem custo
  const pedidosSemCusto = useMemo(() => new Set(baseFiltrada.filter((l) => l.custo === 0).map((l) => l.pack || l.pedido)).size, [baseFiltrada]);
  // Pedidos com prejuízo (soma do que sobrou de todos os itens do pedido abaixo de zero)
  const negativos = useMemo(() => {
    const soma = new Map<string, number>();
    baseFiltrada.forEach((l) => { const k = l.pack || l.pedido; soma.set(k, (soma.get(k) ?? 0) + l.sobra); });
    const chaves = new Set(Array.from(soma.entries()).filter(([, v]) => v < -0.004).map(([k]) => k));
    let valor = 0;
    chaves.forEach((k) => (valor += soma.get(k) ?? 0));
    return { chaves, valor };
  }, [baseFiltrada]);
  // Pedido "sem custo" = algum item do pedido está sem custo; "com custo" = todos os itens têm custo
  const visiveis = useMemo(() => filtrarPorCusto(baseFiltrada, filtroCusto), [baseFiltrada, filtroCusto]);
  // Faixa por marketplace: o que a lista mostraria se você clicasse nele (mesmo período, busca e filtro de custo)
  const totaisMp = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return totaisPorMarketplace((linhas ?? []).filter((l) => passaBusca(l, q)), filtroCusto);
  }, [linhas, busca, filtroCusto]);

  // Um pedido com vários produtos vira uma linha só (valores somados, produtos listados dentro dela).
  const grupos = useMemo(() => {
    const mapa = new Map<string, Linha[]>();
    visiveis.forEach((l) => mapa.set(l.pack || l.pedido, [...(mapa.get(l.pack || l.pedido) ?? []), l]));
    return Array.from(mapa.values()).map((itens) => {
      const p = itens[0];
      const preco = soma(itens, "preco");
      const custo = soma(itens, "custo");
      const sobra = soma(itens, "sobra");
      return {
        ...p,
        pedido: p.pack || p.pedido,
        pedidosML: Array.from(new Set(itens.map((i) => i.pedido))),
        itens,
        preco,
        custo,
        sobra,
        comissao: soma(itens, "comissao"),
        taxaFixa: itens.reduce((t, i) => t + i.taxaFixa, 0),
        afiliado: soma(itens, "afiliado"),
        origem: itens.find((i) => i.origem)?.origem ?? "",
        criador: itens.find((i) => i.criador)?.criador ?? "",
        comissaoPadrao: itens.reduce((t, i) => t + i.comissaoPadrao, 0),
        frete: soma(itens, "frete"),
        freteComprador: soma(itens, "freteComprador"),
        impostos: soma(itens, "impostos"),
        manual: itens.some((i) => i.manual),
        margem: preco > 0 ? (sobra / preco) * 100 : 0,
        roi: custo > 0 ? (sobra / custo) * 100 : null,
        pendente: itens.find((i) => !(i.custo > 0)),
      };
    });
  }, [visiveis]);

  // Pedidos na ordem escolhida; vazios (ROI sem custo, SKU em branco) ficam sempre por último
  const ordenados = useMemo(() => {
    type Grupo = (typeof grupos)[number];
    const valor = (g: Grupo): number | string | null => {
      switch (ordem.col) {
        case "data":
          return new Date(g.data).getTime();
        case "produto":
          return (g.produto || "").toLowerCase();
        case "sku":
          return (g.sku || "").toLowerCase();
        case "uf":
          return g.uf === "—" ? "" : g.uf;
        case "repasse":
          return g.preco - g.comissao - g.frete;
        case "roi":
          return g.roi;
        default:
          return g[ordem.col];
      }
    };
    const fator = ordem.dir === "asc" ? 1 : -1;
    return [...grupos].sort((a, b) => {
      const va = valor(a);
      const vb = valor(b);
      const aVazio = va == null || va === "";
      const bVazio = vb == null || vb === "";
      if (aVazio || bVazio) return aVazio && bVazio ? 0 : aVazio ? 1 : -1;
      const r = typeof va === "string" ? va.localeCompare(String(vb), "pt-BR", { numeric: true }) : (va as number) - (vb as number);
      return r !== 0 ? fator * r : new Date(b.data).getTime() - new Date(a.data).getTime();
    });
  }, [grupos, ordem]);

  // Título de coluna clicável para ordenar
  const cab = (col: ColOrdem, rotulo: string, espaco = "px-4 py-4", direita = false, dica?: string) => {
    const ativa = ordem.col === col;
    return (
      <th className={`sticky z-20 bg-white shadow-[0_1px_0_#e2e8f0] ${espaco} ${direita ? "text-right" : ""}`} style={{ top: "calc(var(--barra-h, 4.5rem) + 4px)" }} title={dica} aria-sort={ativa ? (ordem.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button
          type="button"
          onClick={() => ordenarPor(col)}
          className={`inline-flex items-center gap-1 transition-colors hover:text-slate-900 ${ativa ? "text-slate-900" : ""}`}
          title={`Ordenar por ${NOME_COLUNA[col]}`}
        >
          {rotulo}
          <span className={`text-[10px] ${ativa ? "text-brand" : "text-slate-300"}`} aria-hidden="true">
            {ativa ? (ordem.dir === "asc" ? "▲" : "▼") : "↕"}
          </span>
        </button>
      </th>
    );
  };

  const totalPreco = soma(visiveis, "preco");
  const totalCusto = soma(visiveis, "custo");
  const totalSobra = soma(visiveis, "sobra");
  const totalTaxa = soma(visiveis, "comissao");
  const totalAfiliado = soma(visiveis, "afiliado");
  const [verRanking, setVerRanking] = useState(false);
  const ranking = useMemo(() => {
    const m = new Map<string, { criador: string; pedidos: Set<string>; fat: number; afil: number; lucro: number; live: number; provaveis: number }>();
    for (const l of visiveis) {
      if (!l.criador && l.afiliado <= 0 && l.origem !== "live" && l.origem !== "afiliado") continue;
      const c = lerCriador(l.criador);
      const chave = c ? c.principal.toLowerCase() : "(@ não identificado)";
      const r = m.get(chave) ?? { criador: c ? `@${c.principal}` : "(@ não identificado)", pedidos: new Set<string>(), fat: 0, afil: 0, lucro: 0, live: 0, provaveis: 0 };
      if (c?.provavel) r.provaveis += 1;
      r.pedidos.add(String(l.pedido));
      r.fat += l.preco;
      r.afil += l.afiliado;
      r.lucro += l.sobra;
      if (l.origem === "live") r.live += 1;
      m.set(chave, r);
    }
    return [...m.values()].sort((a, b) => b.fat - a.fat);
  }, [visiveis]);

  // Identificar o criador (@) das vendas de afiliado da TikTok: a TikTok não informa no pedido, então o servidor cruza os pedidos do dia
  // com os relatórios de vídeos e LIVEs da loja. Vendas sem criador (ou só com "provável") agrupadas por loja e dia.
  type RespCriadores = { dia: string; afiliados: number; analisados: number; certos: number; provaveis: number; semDado: number; relato: string[]; parou: string };
  const [identificando, setIdentificando] = useState(false);
  const [progCriadores, setProgCriadores] = useState("");
  const [resCriadores, setResCriadores] = useState<null | { certos: number; provaveis: number; semDado: number; dias: number; relato: string; erro: string }>(null);
  const [copiouRelato, setCopiouRelato] = useState(false);
  const pendentesCriador = useMemo(() => {
    const m = new Map<string, { loja: string; dia: string; n: number }>();
    for (const l of visiveis) {
      if (l.mp !== "tiktok_shop" || !l.contaId) continue;
      if (!(l.afiliado > 0 || l.origem === "afiliado")) continue;
      const c = lerCriador(l.criador);
      if (c && !c.provavel) continue;
      const dia = diaBrasilia(l.data);
      if (!dia) continue;
      const k = `${l.contaId}|${dia}`;
      m.set(k, { loja: l.contaId, dia, n: (m.get(k)?.n ?? 0) + 1 });
    }
    return [...m.values()].sort((a, b) => b.dia.localeCompare(a.dia));
  }, [visiveis]);
  const vendasSemCriador = pendentesCriador.reduce((t, x) => t + x.n, 0);
  async function identificarCriadores() {
    if (identificando || !pendentesCriador.length) return;
    const alvo = pendentesCriador.slice(0, 31);
    const dataBR = (d: string) => d.split("-").reverse().join("/");
    setIdentificando(true);
    setErro("");
    setResCriadores(null);
    const acum = { certos: 0, provaveis: 0, semDado: 0, dias: 0, relato: [] as string[], erro: "" };
    try {
      for (let i = 0; i < alvo.length; i++) {
        const a = alvo[i];
        setProgCriadores(`Dia ${i + 1} de ${alvo.length} (${dataBR(a.dia)})…`);
        try {
          const r = await apiFetch<RespCriadores>("/api/tiktok/criadores", { method: "POST", body: JSON.stringify({ shop_id: a.loja, dia: a.dia }) });
          acum.certos += r.certos;
          acum.provaveis += r.provaveis;
          acum.semDado += r.semDado;
          acum.dias += 1;
          acum.relato.push(`=== ${nomeLoja(a.loja) || a.loja} · ${dataBR(a.dia)} ===`, ...(r.relato ?? []), r.parou ? `(${r.parou})` : "", "");
        } catch (e) {
          acum.erro = mensagemErro(e);
          acum.relato.push(`=== ${nomeLoja(a.loja) || a.loja} · ${dataBR(a.dia)} ===`, `ERRO: ${acum.erro}`, "");
        }
      }
    } finally {
      setIdentificando(false);
      setProgCriadores("");
      setResCriadores({ certos: acum.certos, provaveis: acum.provaveis, semDado: acum.semDado, dias: acum.dias, relato: acum.relato.join("\n"), erro: acum.erro });
      carregarRef.current();
    }
  }
  async function copiarRelato() {
    try {
      await navigator.clipboard.writeText(resCriadores?.relato ?? "");
      setCopiouRelato(true);
      setTimeout(() => setCopiouRelato(false), 2500);
    } catch {
      /* navegador sem permissão para copiar: o texto continua na tela */
    }
  }
  const totalFrete = soma(visiveis, "frete");
  const totalFreteComprador = soma(visiveis, "freteComprador");
  const totalImpostos = soma(visiveis, "impostos");
  const cor = (v: number) => (v < 0 ? "text-red-700" : "text-emerald-700");
  const margemTotal = totalPreco > 0 ? (totalSobra / totalPreco) * 100 : null;
  const roiTotal = totalCusto > 0 ? (totalSobra / totalCusto) * 100 : null;

  const atalho = (a: string, b: string) => {
    setDe(a);
    setAte(b);
  };
  const hoje = hojeBR();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Pedidos</h1>
          <p className="mt-1 text-sm text-slate-600">
            Por padrão, só os pedidos de hoje. Escolha as datas para ver vendas antigas. As vendas chegam pela sincronização em{" "}
            <Link href="/dashboard/integracoes" className="underline">Integrações</Link>.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-500" title="Ao abrir e a cada 3 minutos, esta tela busca os pedidos novos nos marketplaces e completa o custo dos que estão sem custo">
            <input type="checkbox" checked={autoLigado} onChange={(e) => { setAutoLigado(e.target.checked); try { localStorage.setItem("pedidos_auto", e.target.checked ? "1" : "0"); } catch { /* sem armazenamento */ } }} />
            Atualizar a cada 3 min
            {rodandoAuto ? <span className="text-brand">· atualizando…</span> : ultimaAuto ? <span>· última às {ultimaAuto.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span> : null}
          </label>
          <div className="flex flex-wrap items-end justify-end gap-2">
            <button className="btn-ghost" onClick={sondarNotaAmostra} disabled={sondaNota.rodando} title="Teste: procura a nota fiscal (chave e valor) nos pedidos de amostra da TikTok dos últimos 30 dias">
              {sondaNota.rodando ? "Procurando…" : "Testar nota das amostras"}
            </button>
            <button className="btn-ghost" onClick={() => setModalLojas("sem_custo")} disabled={reprocessando || reprocessandoCustos} title="Só nas vendas do período que estão sem custo: aplica o custo atual de cada produto no armazém">
              {reprocessandoCustos && progresso.startsWith("Analisando") ? "Buscando custos…" : "Reprocessar sem custo"}
            </button>
            <button className="btn-ghost" onClick={() => setModalLojas("custos")} disabled={reprocessando || reprocessandoCustos} title="Recalcula o custo das vendas do período com o custo cadastrado na data de cada venda">
              {reprocessandoCustos ? "Reprocessando custos…" : "Reprocessar custos"}
            </button>
            <button className="btn" onClick={() => setModalLojas("pedidos")} disabled={reprocessando || reprocessandoCustos}>
              {reprocessando ? "Reprocessando…" : "Reprocessar pedidos"}
            </button>
          </div>
          {sondaNota.texto && (
            <details open className="w-full max-w-3xl rounded border border-slate-200 bg-white p-2 text-xs text-slate-700">
              <summary className="cursor-pointer font-medium">Resultado do teste da nota das amostras</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all">{sondaNota.texto}</pre>
            </details>
          )}
          {progresso && (
            <div className="w-80 max-w-full">
              {fracaoProg != null && (
                <div className="mb-1 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracaoProg * 100)}>
                    <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500" style={{ width: `${Math.max(3, fracaoProg * 100)}%` }} />
                  </div>
                  <span className="w-9 text-right font-mono text-[11px] font-semibold text-slate-700">{Math.round(fracaoProg * 100)}%</span>
                </div>
              )}
              <p className="truncate text-right font-mono text-[11px] text-slate-500">{progresso}</p>
            </div>
          )}
        </div>
      </div>
      {modalLojas && (
        <ModalLojas
          titulo={modalLojas === "pedidos" ? "Reprocessar pedidos" : modalLojas === "sem_custo" ? "Reprocessar pedidos sem custo (custo atual)" : "Reprocessar custos"}
          lojas={lojas}
          onClose={() => setModalLojas(null)}
          onConfirmar={(ids) => {
            const qual = modalLojas;
            setModalLojas(null);
            if (qual === "pedidos") reprocessar(ids);
            else if (qual === "sem_custo") reprocessarSemCusto(ids);
            else reprocessarCustos(ids);
          }}
        />
      )}

      {erro && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {aviso && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{aviso}</p>}
      {resumoSC && (() => {
        const sc = resumoSC;
        const totalCusto = sc.atualizadas.reduce((t, x) => t + (x.custo ?? 0), 0);
        const semAntes = sc.atualizadas.length + sc.continuam.length;
        const pct = semAntes ? Math.round((sc.atualizadas.length / semAntes) * 100) : 100;
        // Agrupa as que continuam sem custo por SKU, para saber o que cadastrar no armazém
        const grupos = new Map<string, { produto: string; sku: string | null; motivo: string; pedidos: number; pecas: number }>();
        sc.continuam.forEach((x) => {
          const k = `${x.sku ?? ""}|${x.motivo ?? ""}|${x.sku ? "" : x.produto}`;
          const g = grupos.get(k) ?? { produto: x.produto, sku: x.sku, motivo: x.motivo ?? "", pedidos: 0, pecas: 0 };
          g.pedidos += 1;
          g.pecas += x.qtd;
          grupos.set(k, g);
        });
        const listaGrupos = Array.from(grupos.values()).sort((a, b) => b.pedidos - a.pedidos);
        return (
          <div className="card space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">Reprocessar sem custo · resultado</p>
                <p className="text-xs text-slate-500">
                  Período {de.split("-").reverse().join("/")} a {ate.split("-").reverse().join("/")} · {sc.analisadas} vendas analisadas · levou {Math.max(1, Math.round((sc.fim - sc.inicio) / 1000))}s
                </p>
              </div>
              <button className="text-xs text-slate-500 hover:underline" onClick={() => setResumoSC(null)}>Fechar</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Estavam sem custo</p><p className="text-xl font-semibold tabular-nums">{semAntes}</p></div>
              <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Receberam o custo atual</p><p className="text-xl font-semibold tabular-nums text-emerald-800">{sc.atualizadas.length}</p><p className="text-[11px] text-emerald-700">{brl(totalCusto)} de custo lançado</p></div>
              <div className="rounded-xl bg-red-50 p-3"><p className="text-xs text-red-700">Continuam sem custo</p><p className="text-xl font-semibold tabular-nums text-red-800">{sc.continuam.length}</p><p className="text-[11px] text-red-700">{listaGrupos.length} {listaGrupos.length === 1 ? "produto" : "produtos"} para acertar</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Não mexidas</p><p className="text-xl font-semibold tabular-nums">{sc.jaTinham + sc.manuais}</p><p className="text-[11px] text-slate-500">{sc.jaTinham} já tinham custo · {sc.manuais} custo manual</p></div>
            </div>
            {sc.ligados > 0 && <p className="rounded-md bg-emerald-50 p-2 text-xs text-emerald-800">{sc.ligados} {sc.ligados === 1 ? "anúncio estava" : "anúncios estavam"} sem produto e {sc.ligados === 1 ? "foi ligado" : "foram ligados"} ao armazém pelo SKU. As próximas vendas deles já entram com custo.</p>}
            {sc.falhas > 0 && <p className="rounded-md bg-red-50 p-2 text-xs text-red-700">{sc.falhas} {sc.falhas === 1 ? "venda não pôde ser gravada" : "vendas não puderam ser gravadas"}{sc.erroGravar ? `: ${sc.erroGravar}` : ""}. Me mande esta mensagem.</p>}
            <div>
              <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Vendas sem custo resolvidas</span><span className="font-mono font-semibold text-slate-700">{pct}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
            </div>
            <div className="flex gap-2 text-sm">
              <button className={verSC === "continuam" ? "btn" : "btn-ghost"} onClick={() => setVerSC(verSC === "continuam" ? null : "continuam")}>Continuam sem custo ({sc.continuam.length})</button>
              <button className={verSC === "atualizadas" ? "btn" : "btn-ghost"} onClick={() => setVerSC(verSC === "atualizadas" ? null : "atualizadas")}>Receberam custo ({sc.atualizadas.length})</button>
            </div>
            {verSC === "continuam" && (listaGrupos.length ? (
              <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-3 py-2">Produto / SKU</th><th className="px-3 py-2">Por quê</th><th className="px-3 py-2 text-right">Pedidos</th><th className="px-3 py-2 text-right">Peças</th></tr></thead>
                  <tbody>
                    {listaGrupos.map((g, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="px-3 py-2"><p className="line-clamp-1">{g.produto}</p><p className="font-mono text-[11px] text-slate-500">{g.sku ?? "sem SKU"}</p></td>
                        <td className="px-3 py-2 text-xs text-red-700">{g.motivo}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{g.pedidos}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{g.pecas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm text-emerald-700">Nenhuma venda ficou sem custo.</p>)}
            {verSC === "atualizadas" && (sc.atualizadas.length ? (
              <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-3 py-2">Pedido</th><th className="px-3 py-2">Produto / SKU</th><th className="px-3 py-2 text-right">Qtd</th><th className="px-3 py-2 text-right">Custo lançado</th></tr></thead>
                  <tbody>
                    {sc.atualizadas.map((x, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="px-3 py-2 font-mono text-xs">{x.pedido}</td>
                        <td className="px-3 py-2"><p className="line-clamp-1">{x.produto}</p><p className="font-mono text-[11px] text-slate-500">{x.sku ?? "sem SKU"}</p></td>
                        <td className="px-3 py-2 text-right tabular-nums">{x.qtd}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{brl(x.custo ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm text-slate-500">Nenhuma venda recebeu custo nesta rodada.</p>)}
          </div>
        );
      })()}

      <div className="card flex flex-wrap items-end gap-4">
        <div>
          <label className="label">De</label>
          <input type="date" className="input" value={de} max={ate} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div>
          <label className="label">Até</label>
          <input type="date" className="input" value={ate} min={de} max={hoje} onChange={(e) => setAte(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            ["Hoje", hoje, hoje],
            ["Ontem", somarDias(hoje, -1), somarDias(hoje, -1)],
            ["7 dias", somarDias(hoje, -6), hoje],
            ["30 dias", somarDias(hoje, -29), hoje],
            ["Este mês", primeiroDoMes(), hoje],
          ].map(([nome, a, b]) => (
            <button key={nome} className={`rounded-md border px-3 py-2 text-sm ${de === a && ate === b ? "border-brand bg-brand-light text-brand" : "border-slate-200 text-slate-700 hover:bg-slate-100"}`} onClick={() => atalho(a, b)}>
              {nome}
            </button>
          ))}
        </div>
        {lojas.length > 0 && <SeletorLoja lojas={lojas} valor={lojaSel} onChange={escolherLoja} textoTodas={mpSel ? `Todas (${NOME_MP[mpSel] ?? mpSel})` : "Todas as lojas"} />}
        <div>
          <label className="label">Custo</label>
          <select className={`input ${filtroCusto !== "todos" ? "!border-brand !text-brand" : ""}`} value={filtroCusto} onChange={(e) => setFiltroCusto(e.target.value as typeof filtroCusto)}>
            <option value="todos">Todos os pedidos</option>
            <option value="com">Com custo</option>
            <option value="sem">Sem custo</option>
            <option value="negativos">Negativos (prejuízo)</option>
          </select>
        </div>
        <div>
          <label className="label">Origem da venda</label>
          <select className={`input ${filtroOrigem !== "todas" ? "!border-brand !text-brand" : ""}`} value={filtroOrigem} onChange={(e) => setFiltroOrigem(e.target.value as typeof filtroOrigem)}>
            <option value="todas">Todas</option>
            <option value="loja">Loja normal (sem afiliado)</option>
            <option value="afiliado">Com afiliado / criador</option>
            <option value="live">LIVE</option>
            <option value="video">Vídeo</option>
            <option value="anuncio">Anúncio</option>
            <option value="amostra">Amostra (TikTok, R$ 0)</option>
          </select>
        </div>
        <div className="min-w-[240px] flex-1">
          <label className="label">Buscar (nº do pedido, produto, SKU ou UF)</label>
          <input className="input" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ex.: 2000012345, jaqueta, SP" />
          {busca.trim() && <div className="mt-1 text-[11px] text-slate-500">Pesquisando em todas as datas, ignorando o filtro de período.</div>}
        </div>
      </div>

      <FaixaMarketplaces itens={totaisMp} selecionado={mpSel} onEscolher={escolherMarketplace} />

      <div className="card p-4">
        <button type="button" className="flex w-full items-center justify-between text-left text-sm font-semibold" onClick={() => setVerRanking(!verRanking)}>
          <span>Ranking de criadores ({ranking.length}) <span className="font-normal text-slate-500">· quem mais vendeu nos pedidos filtrados</span></span>
          <span className="text-slate-400">{verRanking ? "▲" : "▼"}</span>
        </button>
        {(vendasSemCriador > 0 || identificando || resCriadores) && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn" disabled={identificando || !pendentesCriador.length} onClick={identificarCriadores}>
                {identificando ? "Identificando…" : `Identificar criadores (${vendasSemCriador} ${vendasSemCriador === 1 ? "venda" : "vendas"} de afiliado da TikTok sem @)`}
              </button>
              {progCriadores && <span className="text-slate-600">{progCriadores}</span>}
              {!identificando && <span className="text-xs text-slate-500">A TikTok não informa o criador no pedido; o app cruza os pedidos do dia com os vídeos e LIVEs da loja. Roda sozinho todo dia de manhã.</span>}
            </div>
            {resCriadores && !identificando && (
              <div className="space-y-1">
                <p>
                  {resCriadores.certos > 0 && <span className="font-medium text-emerald-700">{resCriadores.certos} identificado{resCriadores.certos === 1 ? "" : "s"} com certeza. </span>}
                  {resCriadores.provaveis > 0 && <span className="font-medium text-amber-700">{resCriadores.provaveis} provável{resCriadores.provaveis === 1 ? "" : "is"} (mais de um criador vendeu no dia). </span>}
                  {resCriadores.semDado > 0 && <span className="font-medium text-slate-700">{resCriadores.semDado} sem dado da TikTok. </span>}
                  {resCriadores.certos + resCriadores.provaveis + resCriadores.semDado === 0 && !resCriadores.erro && <span className="text-slate-600">Nenhuma venda para analisar. </span>}
                  {resCriadores.erro && <span className="text-red-700">{resCriadores.erro}</span>}
                </p>
                <details className="text-xs text-slate-600">
                  <summary className="cursor-pointer font-medium">Relatório técnico (o que a TikTok respondeu)</summary>
                  <div className="mt-2">
                    <button type="button" className="btn-ghost mb-2" onClick={copiarRelato}>{copiouRelato ? "Copiado!" : "Copiar relatório"}</button>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-white p-2">{resCriadores.relato}</pre>
                  </div>
                </details>
              </div>
            )}
          </div>
        )}
        {verRanking && (ranking.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nenhum pedido com afiliado/criador nos filtros atuais.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500"><tr><th className="py-1 pr-3">#</th><th className="pr-3">Criador</th><th className="pr-3 text-right">Pedidos</th><th className="pr-3 text-right">Vendas</th><th className="pr-3 text-right">Comissão do afiliado</th><th className="pr-3 text-right">% pago</th><th className="pr-3 text-right">Sobrou</th><th className="text-right">Em LIVE</th></tr></thead>
              <tbody>
                {ranking.map((r, i) => (
                  <tr key={r.criador} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 text-slate-400">{i + 1}</td>
                    <td className="pr-3 font-medium">{r.criador}{r.provaveis > 0 && <span className="ml-1.5 text-[11px] font-normal text-amber-700">({r.provaveis === 1 ? "1 venda provável" : `${r.provaveis} vendas prováveis`})</span>}</td>
                    <td className="pr-3 text-right">{r.pedidos.size}</td>
                    <td className="pr-3 text-right">{brl(r.fat)}</td>
                    <td className="pr-3 text-right">{r.afil > 0 ? brl(r.afil) : "—"}</td>
                    <td className="pr-3 text-right">{r.afil > 0 && r.fat > 0 ? `${((r.afil / r.fat) * 100).toFixed(1)}%` : "—"}</td>
                    <td className="pr-3 text-right">{brl(r.lucro)}</td>
                    <td className="text-right">{r.live || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Resumo t="Pedidos" v={String(grupos.length)} />
          <Resumo t="Faturamento" v={brl(totalPreco)} />
          <Resumo t="Sobrou" v={brl(totalSobra)} cls={cor(totalSobra)} />
          <Resumo t="Taxa do marketplace" v={brl(totalTaxa)} sub={pDe(totalTaxa, totalPreco)} />
          <Resumo t="Frete pago por você" v={brl(totalFrete)} sub={pDe(totalFrete, totalPreco)} />
          <Resumo t="Frete pago pelo comprador" v={brl(totalFreteComprador)} sub={pDe(totalFreteComprador, totalPreco)} />
          <Resumo t="Impostos" v={brl(totalImpostos)} sub={pDe(totalImpostos, totalPreco)} />
          <Resumo t="Custo dos produtos" v={brl(totalCusto)} sub={pDe(totalCusto, totalPreco)} />
          <Resumo t="Margem / ROI" v={`${margemTotal != null ? pct(margemTotal) : "—"} / ${roiTotal != null ? pct(roiTotal) : "—"}`} />
        </div>
        <Pizza
          total={totalPreco}
          partes={[
            { nome: "Custo dos produtos", valor: totalCusto, cor: "#D9D2F5" },
            { nome: "Taxa do marketplace", valor: totalTaxa, cor: "#B7A8FF" },
            { nome: "Frete pago por você", valor: totalFrete, cor: "#8E78FF" },
            { nome: "Impostos", valor: totalImpostos, cor: "#5B3DF5" },
            { nome: "Sobrou", valor: Math.max(0, totalSobra), cor: "#1D1840" },
          ]}
        />
      </div>

      {(
        <>
          {(negativos.chaves.size > 0 || soNegativos) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white">!</span>
                {negativos.chaves.size > 0 ? (
                  <span>
                    Você tem <b>{negativos.chaves.size} {negativos.chaves.size === 1 ? "pedido negativo" : "pedidos negativos"}</b> {de === ate ? `em ${de.split("-").reverse().join("/")}` : `de ${de.split("-").reverse().join("/")} a ${ate.split("-").reverse().join("/")}`}: prejuízo de <b>{brl(Math.abs(negativos.valor))}</b>.
                  </span>
                ) : (
                  <span>Nenhum pedido negativo neste período.</span>
                )}
              </p>
              <button className={soNegativos ? "btn" : "rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700"} onClick={() => setSoNegativos(!soNegativos)}>
                {soNegativos ? "Mostrar todos os pedidos" : "Ver só pedidos negativos"}
              </button>
            </div>
          )}

          {(pedidosSemCusto > 0 || soSemCusto) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              <p>
                {pedidosSemCusto > 0 ? (
                  <>
                    Você tem <b>{pedidosSemCusto} {pedidosSemCusto === 1 ? "pedido" : "pedidos"}</b> sem ter informado o custo, então o lucro {pedidosSemCusto === 1 ? "dele aparece" : "deles aparece"} maior que o real.
                    Informe o custo na linha ou ligue o anúncio a um produto em Produtos &gt; Anúncios Marketplace e reprocesse os pedidos.
                  </>
                ) : (
                  <>Nenhum pedido sem custo neste período.</>
                )}
              </p>
              <button className={soSemCusto ? "btn" : "btn-ghost"} onClick={() => setSoSemCusto(!soSemCusto)}>
                {soSemCusto ? "Mostrar todos os pedidos" : "Ver só pedidos sem custo"}
              </button>
            </div>
          )}

          {(ordem.col !== ORDEM_PADRAO.col || ordem.dir !== ORDEM_PADRAO.dir) && (
            <p className="text-sm text-slate-600">
              Ordenado por <b>{NOME_COLUNA[ordem.col]}</b> ({sentido(ordem)}).{" "}
              <button type="button" className="font-medium text-brand underline" onClick={ordemNormal}>
                Voltar para os mais recentes
              </button>
            </p>
          )}
          <div className="space-y-2 md:hidden">
            {!linhas ? (
              <p className="text-sm text-slate-500">Carregando…</p>
            ) : visiveis.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum pedido neste período.</p>
            ) : (
              <>
                <div className="card flex items-center justify-between !p-3 text-sm">
                  <span className="text-slate-500">{grupos.length} pedidos · {brl(totalPreco)}</span>
                  <span className={`font-bold ${cor(totalSobra)}`}>{brl(totalSobra)}</span>
                </div>
                {ordenados.map((l) => {
                  const it0 = l.itens[0];
                  const qtdT = l.itens.reduce((t, i) => t + i.qtd, 0);
                  const semCusto = l.custo <= 0;
                  return (
                    <details key={l.id} className="card !p-3">
                      <summary className="flex cursor-pointer list-none items-center gap-2">
                        <MarcaMP mp={l.mp} />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="flex items-center gap-1.5 text-[12px]">
                            <span className="truncate font-mono font-semibold">{l.pedido}</span>
                            {nomeLoja(l.contaId) && <span className="shrink-0 rounded bg-brand-light px-1 py-0.5 text-[10px] font-semibold text-brand">{nomeLoja(l.contaId)}</span>}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-700">
                            {qtdT > 1 && <b className="text-amber-600">{qtdT}x </b>}
                            {it0?.produto}
                            {l.itens.length > 1 ? ` +${l.itens.length - 1}` : ""}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-slate-500">
                            {new Date(l.data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                            {" · "}
                            <span className="font-mono">{l.itens.length > 1 ? `${l.itens.length} SKUs` : l.sku || "sem SKU"}</span>
                            {l.origem ? ` · ${ORIGENS_VENDA[l.origem] ?? l.origem}` : ""}
                          </div>
                        </div>
                        <div className="shrink-0 text-right leading-tight">
                          <div className={`text-sm font-bold tabular-nums ${cor(l.sobra)}`}>{brl(l.sobra)}</div>
                          <div className={`text-[11px] tabular-nums ${cor(l.margem)}`}>{semCusto ? "sem custo" : pct(l.margem)}</div>
                        </div>
                      </summary>
                      <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs">
                        {[
                          ["Venda", brl(l.preco)],
                          ["Comissão", brl(Math.max(0, l.comissao - l.afiliado))],
                          ...(l.afiliado > 0 ? [["Afiliado", brl(l.afiliado)]] : []),
                          ["Frete", brl(l.frete)],
                          ["Impostos", brl(l.impostos)],
                          ["Custo", l.custo > 0 ? brl(l.custo) : "—"],
                          ["ROI", l.roi == null ? "—" : pct(l.roi)],
                        ].map(([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <span className="text-slate-500">{k}</span>
                            <span className="font-mono tabular-nums">{v}</span>
                          </div>
                        ))}
                        {l.itens.map((i) =>
                          editId === i.id ? (
                            <div key={i.id} className="space-y-1.5 rounded bg-slate-50 p-2">
                              <input autoFocus className="input" inputMode="decimal" placeholder="Custo de 1 peça" value={custoManual} onChange={(e) => setCustoManual(e.target.value)} />
                              <input type="password" className="input" placeholder="Senha master" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} />
                              <div className="flex gap-2">
                                <button className="btn flex-1 !py-1.5 text-xs" onClick={() => salvarCusto(i)} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
                                <button className="btn-ghost !py-1.5 text-xs" onClick={() => setEditId(null)}>Cancelar</button>
                              </div>
                            </div>
                          ) : (
                            <button
                              key={i.id}
                              className="block w-full text-right text-[11px] text-amber-700 underline"
                              onClick={() => { setEditId(i.id); setCustoManual(i.custo > 0 ? String(Math.round((i.custo / Math.max(1, i.qtd)) * 100) / 100).replace(".", ",") : ""); setSenha(""); }}
                            >
                              {i.custo > 0 ? "editar custo" : "informar custo"}{l.itens.length > 1 ? ` · ${i.sku || i.produto.slice(0, 18)}` : ""}
                            </button>
                          ),
                        )}
                      </div>
                    </details>
                  );
                })}
              </>
            )}
          </div>
          <div className="card hidden overflow-x-auto p-0 md:block 2xl:overflow-x-clip">
            {!linhas ? (
              <p className="p-5 text-sm text-slate-500">Carregando…</p>
            ) : visiveis.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">Nenhum pedido neste período. Escolha outras datas ou reprocesse os pedidos.</p>
            ) : (
              <table className="w-full min-w-[1400px] text-[15px]">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[13px] font-medium text-slate-500">
                    {cab("data", "Pedido", "px-5 py-4")}
                    {cab("produto", "Produto")}
                    {cab("sku", "SKU")}
                    {cab("uf", "UF")}
                    {cab("preco", "Venda", "px-4 py-4", true)}
                    {cab("repasse", "Repasse", "px-4 py-4", true, "Venda – comissão – frete: o que o marketplace libera para você")}
                    {cab("comissao", "Comissão", "px-4 py-4", true, "Comissão padrão do marketplace (sem a parte do afiliado)")}
                    {cab("afiliado", "Afiliado", "px-4 py-4", true, "Comissão paga ao afiliado/criador e de onde veio a venda")}
                    {cab("frete", "Frete", "px-4 py-4", true)}
                    {cab("freteComprador", "Frete comprador", "px-4 py-4", true, "Informativo: não entra na conta do lucro")}
                    {cab("impostos", "Impostos", "px-4 py-4", true)}
                    {cab("custo", "Custo", "px-4 py-4", true)}
                    {cab("sobra", "Sobrou", "px-4 py-4", true)}
                    {cab("margem", "Margem contrib.", "px-4 py-4", true)}
                    {cab("roi", "ROI", "px-5 py-4", true)}
                  </tr>
                </thead>
                <tbody>
                  {ordenados.map((l) => (
                    <Fragment key={l.id}>
                      <tr className="border-b border-slate-100 align-top">
                        <td className="px-5 py-5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <MarcaMP mp={l.mp} />
                            <span className="font-mono text-sm">{l.pedido}</span>
                            {lojas.length > 1 && nomeLoja(l.contaId) && <span className="rounded bg-brand-light px-1.5 py-0.5 text-[10px] font-semibold text-brand">{nomeLoja(l.contaId)}</span>}
                            {l.origem && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">{ORIGENS_VENDA[l.origem] ?? l.origem}</span>}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {new Date(l.data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                            {lojas.length <= 1 && nomeLoja(l.contaId) ? ` · ${nomeLoja(l.contaId)}` : ""}
                          </div>
                          {l.pedidosML.length > 1 && <div className="mt-0.5 font-mono text-[10px] text-slate-400">pedidos {l.pedidosML.map((x) => x.slice(-6)).join(" · ")}</div>}
                        </td>
                        <td className="max-w-[340px] px-4 py-5 leading-snug">
                          {l.itens.map((i) => (
                            <div key={i.id} className={`flex items-start gap-2 ${l.itens.length > 1 ? "mb-1.5 last:mb-0" : ""}`}>
                              <span
                                className={`shrink-0 font-bold tabular-nums ${i.qtd > 1 ? "text-amber-600" : "text-slate-500"}`}
                                title={`Quantidade comprada: ${i.qtd} ${i.qtd > 1 ? "unidades" : "unidade"}`}
                              >
                                {i.qtd}x
                              </span>
                              <span>
                              {i.produto}
                              {l.itens.length > 1 && i.sku && <span className="ml-2 font-mono text-[11px] text-slate-500">{i.sku}</span>}
                              </span>
                            </div>
                          ))}
                        </td>
                        <td className="px-4 py-5 font-mono text-xs">
                          {l.itens.length > 1 ? (
                            <>
                              <div className="font-semibold text-slate-700">{l.itens.reduce((t, i) => t + i.qtd, 0)} itens</div>
                              <div className="mt-0.5 text-[11px] text-slate-500">{l.itens.length} {l.itens.length === 1 ? "variação" : "variações"}</div>
                            </>
                          ) : (
                            l.sku || "—"
                          )}
                        </td>
                        <td className="px-4 py-5">{l.uf}</td>
                        {(() => {
                          const rep = l.preco - l.comissao - l.frete;
                          const f = (n: number) => pCel(n, l.preco);
                          const plat = Math.max(0, l.comissao - l.afiliado);
                          return (
                            <>
                              <td className="px-4 py-5 text-right">
                                <Tip titulo="Venda" nota={l.itens.length > 1 ? "Soma do preço dos itens do pacote (preço unitário × quantidade). Não inclui o frete que o comprador pagou." : "Preço do produto × quantidade vendida. Não inclui o frete que o comprador pagou."}>
                                  {brl(l.preco)}
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right font-medium">
                                <Tip titulo={`Repasse · ${NOME_MP[l.mp] ?? "Marketplace"}`} linhas={[["Venda", brl(l.preco)], ["− Comissão" + (l.taxaFixa > 0 ? " + taxa fixa" : ""), brl(l.comissao)], ["− Frete (por sua conta)", brl(l.frete)], ["= Repasse", brl(rep)]]} nota={`Ainda não desconta imposto nem custo do produto. ${l.mp === "shopee" ? "Confere com o extrato do pedido na Shopee." : l.mp === "tiktok_shop" ? "Confere com o extrato financeiro do pedido na TikTok Shop (estimado até o pedido ser liquidado)." : "Confere com o “Total” do Detalhe do recebimento do Mercado Livre."}`}>
                                  {brl(rep)}
                                  <Pc v={f(rep)} />
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right">
                                <Tip
                                  titulo={`Comissão · ${NOME_MP[l.mp] ?? "Marketplace"}`}
                                  linhas={
                                    l.taxaFixa > 0
                                      ? [
                                          ["Comissão padrão", `${brl(l.comissaoPadrao)} · ${f(l.comissaoPadrao) ?? "—"}`],
                                          ["Taxa fixa", `${brl(l.taxaFixa)} · ${f(l.taxaFixa) ?? "—"}`],
                                          ["Demais taxas", `${brl(Math.max(0, plat - l.comissaoPadrao - l.taxaFixa))} · ${f(Math.max(0, plat - l.comissaoPadrao - l.taxaFixa)) ?? "—"}`],
                                          ["Total cobrado", `${brl(plat)} · ${f(plat) ?? "—"}`],
                                        ]
                                      : [[`Cobrado ${l.mp === "shopee" || l.mp === "tiktok_shop" ? "pela" : "pelo"} ${NOME_MP[l.mp] ?? "marketplace"}`, brl(plat)], ["% da venda", f(plat) ?? "—"]]
                                  }
                                  nota={l.mp === "shopee" ? "Tarifa da Shopee: comissão padrão (por faixa de preço) + taxa fixa por item + demais taxas do extrato (serviço adicional, transação…)." : l.mp === "tiktok_shop" ? "Tarifa da TikTok Shop: comissão (por faixa de preço, com o programa de frete grátis) + tarifa fixa por item. Vem do extrato financeiro do pedido quando a TikTok informa; senão, da tabela de taxas." : "Tarifa de venda do Mercado Livre (percentual + valor fixo por unidade, quando houver)."}
                                >
                                  {brl(plat)}
                                  <Pc v={f(plat)} />
                                  {l.taxaFixa > 0 && <div className="text-[11px] text-slate-500">fixa {brl(l.taxaFixa)} · demais {brl(Math.max(0, plat - l.comissaoPadrao - l.taxaFixa))}</div>}
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right">
                                {l.afiliado > 0 || l.criador || l.origem ? (
                                  <Tip
                                    titulo="Afiliado"
                                    linhas={[
                                      ["Comissão do afiliado", `${brl(l.afiliado)} · ${f(l.afiliado) ?? "—"}`],
                                      ["Origem", ORIGENS_VENDA[l.origem] ?? "não informada"],
                                      ["Criador", l.criador ? rotuloCriador(l.criador) : "não identificado"],
                                    ]}
                                    nota={`Parte da comissão total que foi paga ao afiliado/criador. Já está dentro do que o marketplace cobrou (Repasse e Sobrou não mudam).${l.mp === "tiktok_shop" && !l.criador ? " A TikTok não informa o criador no pedido: use “Identificar criadores” no Ranking de criadores." : ""}${lerCriador(l.criador)?.provavel ? " “Provável”: mais de um criador vendeu nesse dia e a TikTok não diz qual fechou este pedido." : ""}`}
                                  >
                                    {l.afiliado > 0 ? brl(l.afiliado) : "—"}
                                    {l.afiliado > 0 && <Pc v={f(l.afiliado)} />}
                                    {l.criador && <div className={`text-[11px] ${lerCriador(l.criador)?.provavel ? "text-amber-700" : "text-slate-500"}`}>{(() => { const c = lerCriador(l.criador); return c ? `@${c.principal}${c.provavel ? (c.candidatos.length > 1 ? ` +${c.candidatos.length - 1} (provável)` : " (provável)") : ""}` : ""; })()}</div>}
                                  </Tip>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-4 py-5 text-right">
                                <Tip titulo="Frete pago por você" linhas={[["Mercado Envios (sua conta)", brl(l.frete)], ["% da venda", f(l.frete) ?? "—"]]} nota="Em pacote com vários pedidos o frete é cobrado uma vez só.">
                                  {brl(l.frete)}
                                  <Pc v={f(l.frete)} />
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right text-slate-500">
                                <Tip titulo="Frete pago pelo comprador" nota="Só informativo: esse valor não entra na conta do lucro.">
                                  {brl(l.freteComprador)}
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right">
                                <Tip titulo="Impostos" linhas={[["Imposto calculado", brl(l.impostos)], ["% da venda", f(l.impostos) ?? "—"]]} nota="Calculado pelo regime do CNPJ ligado ao anúncio (Simples Nacional ou Lucro Real), configurado em Configurações.">
                                  {brl(l.impostos)}
                                  <Pc v={f(l.impostos)} />
                                </Tip>
                              </td>
                              <td className="px-4 py-5 text-right">
                                {l.custo > 0 && (
                                  <Tip titulo="Custo do produto" linhas={[...(l.itens.length > 1 ? l.itens.map((i) => [`${i.qtd}x ${i.sku || i.produto.slice(0, 24)}`, i.custo > 0 ? `${i.qtd} × ${brl(i.custo / Math.max(1, i.qtd))} = ${brl(i.custo)}` : "sem custo"] as [string, string]) : []), ...(l.itens.length === 1 && l.itens[0].qtd > 1 ? [["Custo de 1 peça", brl(l.custo / l.itens[0].qtd)] as [string, string], ["× Quantidade", String(l.itens[0].qtd)] as [string, string]] : []), ["Custo total da venda", brl(l.custo)], ["% da venda", f(l.custo) ?? "—"]]} nota={l.manual ? "Algum custo foi informado manualmente com a senha master." : "Custo cadastrado no Armazém na data da venda × unidades. Mudar o custo depois não altera esta venda."}>
                                    {brl(l.custo)}
                                    <Pc v={f(l.custo)} />
                                    {l.itens.length === 1 && l.itens[0].qtd > 1 && (
                                      <div className="text-[11px] font-medium text-amber-700 tabular-nums">{l.itens[0].qtd} × {brl(l.custo / l.itens[0].qtd)}</div>
                                    )}
                                    {l.manual && l.itens.length === 1 && <div className="text-[11px] text-slate-500">manual</div>}
                                  </Tip>
                                )}
                                <div className={l.itens.length > 1 ? "mt-2 space-y-1 border-t border-slate-100 pt-2" : "mt-0.5"}>
                                  {l.itens.map((i) => (
                                    <div key={i.id}>
                                      {editId === i.id ? (
                                        <div className="ml-auto flex w-44 flex-col gap-1.5 text-left" onKeyDown={(e) => { if (e.key === "Enter") salvarCusto(i); if (e.key === "Escape") setEditId(null); }}>
                                          {l.itens.length > 1 && <div className="truncate font-mono text-[10px] text-slate-500" title={i.produto}>{i.qtd}x {i.sku || i.produto}</div>}
                                          <input autoFocus className="input py-1 text-right text-[13px]" inputMode="decimal" placeholder="Custo de 1 peça" title={`Custo de 1 peça; o sistema multiplica por ${i.qtd}`} value={custoManual} onChange={(e) => setCustoManual(e.target.value)} />
                                          <p className="text-right text-[11px] text-slate-500">
                                            Custo de <b>1 peça</b>
                                            {i.qtd > 1 && (Number(custoManual.replace(/\./g, "").replace(",", ".")) > 0
                                              ? <> · {i.qtd} × {brl(Number(custoManual.replace(/\./g, "").replace(",", ".")))} = <b className="text-slate-800">{brl(Number(custoManual.replace(/\./g, "").replace(",", ".")) * i.qtd)}</b></>
                                              : <> · será × {i.qtd}</>)}
                                          </p>
                                          <input type="password" className="input py-1 text-[13px]" placeholder="Senha master" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} />
                                          <div className="flex gap-1.5">
                                            <button className="btn flex-1 !px-2 !py-1 text-xs" onClick={() => salvarCusto(i)} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
                                            <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setEditId(null)}>Cancelar</button>
                                          </div>
                                        </div>
                                      ) : l.itens.length > 1 ? (
                                        <button
                                          className="flex w-full items-baseline justify-end gap-1.5 text-[11px] hover:text-indigo-700"
                                          title={`${i.produto} · clique para ${i.custo > 0 ? "editar" : "informar"} o custo (senha master)`}
                                          onClick={() => { setEditId(i.id); setCustoManual(i.custo > 0 ? String(Math.round((i.custo / Math.max(1, i.qtd)) * 100) / 100).replace(".", ",") : ""); setSenha(""); }}
                                        >
                                          <span className="max-w-[90px] truncate font-mono text-slate-400">{i.sku || i.produto}</span>
                                          {i.custo > 0 ? (
                                            <span className="tabular-nums text-slate-600">
                                              {i.qtd > 1 && <span className="text-amber-700">{i.qtd} × {brl(i.custo / i.qtd)} = </span>}
                                              {brl(i.custo)}
                                              {i.manual ? "*" : ""}
                                            </span>
                                          ) : (
                                            <span className="text-amber-700 underline">informar</span>
                                          )}
                                        </button>
                                      ) : i.custo > 0 ? (
                                        <button className="text-[11px] text-slate-400 underline hover:text-indigo-700" title="Editar o custo desta venda (senha master)" onClick={() => { setEditId(i.id); setCustoManual(String(Math.round((i.custo / Math.max(1, i.qtd)) * 100) / 100).replace(".", ",")); setSenha(""); }}>
                                          editar
                                        </button>
                                      ) : (
                                        <button className="block w-full text-right text-amber-700 underline" onClick={() => { setEditId(i.id); setCustoManual(""); setSenha(""); }}>
                                          sem custo · informar
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                  {l.itens.length > 1 && l.itens.some((i) => i.manual) && <div className="text-[10px] text-slate-400">* informado manualmente</div>}
                                </div>
                              </td>
                              <td className={`px-4 py-5 text-right font-semibold ${cor(l.sobra)}`}>
                                <Tip titulo="Sobrou (lucro da venda)" linhas={[["Venda", brl(l.preco)], ["− Comissão", brl(l.comissao)], ["− Frete", brl(l.frete)], ["− Impostos", brl(l.impostos)], ["− Custo", brl(l.custo)], ["= Sobrou", brl(l.sobra)]]}>
                                  {brl(l.sobra)}
                                </Tip>
                              </td>
                              <td className={`px-4 py-5 text-right ${cor(l.margem)}`}>
                                <Tip
                                  titulo="Margem de contribuição"
                                  linhas={[
                                    ...(l.itens.length > 1 ? l.itens.map((i) => [`${i.qtd}x ${i.sku || i.produto.slice(0, 24)}`, `${brl(i.sobra)} · ${pct(i.margem)}`] as [string, string]) : []),
                                    ["Sobrou", brl(l.sobra)],
                                    ["÷ Venda", brl(l.preco)],
                                    ["= Margem total", pct(l.margem)],
                                  ]}
                                  nota={l.itens.length > 1 ? "Margem de cada item = o que sobrou do item ÷ preço do item. O frete do pacote entra no primeiro item." : "Quanto de cada R$ 100 vendidos virou lucro."}
                                >
                                  <span className="font-semibold">{pct(l.margem)}</span>
                                  {l.itens.length > 1 && <div className="text-[10px] uppercase tracking-wide text-slate-400">total</div>}
                                </Tip>
                                {l.itens.length > 1 && (
                                  <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                                    {l.itens.map((i) => (
                                      <div key={i.id} className="flex items-baseline justify-end gap-1.5 text-[11px]" title={`${i.produto} · sobrou ${brl(i.sobra)} de ${brl(i.preco)}`}>
                                        <span className="max-w-[110px] truncate font-mono text-slate-400">{i.qtd}x {i.sku || i.produto}</span>
                                        <span className={`tabular-nums ${cor(i.margem)}`}>{pct(i.margem)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className={`px-5 py-5 text-right ${l.roi == null ? "" : cor(l.roi)}`}>
                                <Tip titulo="ROI: retorno sobre o investimento" linhas={[["Sobrou", brl(l.sobra)], ["÷ Custo do produto", brl(l.custo)], ["= ROI", l.roi == null ? "—" : pct(l.roi)]]} nota="Quanto você ganhou para cada R$ 100 investidos no produto. Sem custo cadastrado, não dá para calcular.">
                                  {l.roi == null ? "—" : pct(l.roi)}
                                </Tip>
                              </td>
                            </>
                          );
                        })()}
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="px-5 py-4" colSpan={4}>Total ({grupos.length})</td>
                    {(() => {
                      const repT = totalPreco - totalTaxa - totalFrete;
                      return (
                        <>
                          <td className="px-4 py-4 text-right">
                            <Tip titulo="Venda total" nota="Soma das vendas listadas.">{brl(totalPreco)}</Tip>
                          </td>
                          <td className="px-4 py-4 text-right">
                            <Tip titulo="Repasse total" linhas={[["Venda", brl(totalPreco)], ["− Comissão", brl(totalTaxa)], ["− Frete", brl(totalFrete)], ["= Repasse", brl(repT)]]}>
                              {brl(repT)}
                              <Pc v={pCel(repT, totalPreco)} />
                            </Tip>
                          </td>
                          <td className="px-4 py-4 text-right">{brl(totalTaxa - totalAfiliado)}<Pc v={pCel(totalTaxa - totalAfiliado, totalPreco)} /></td>
                          <td className="px-4 py-4 text-right">{totalAfiliado > 0 ? <>{brl(totalAfiliado)}<Pc v={pCel(totalAfiliado, totalPreco)} /></> : <span className="text-slate-300">—</span>}</td>
                          <td className="px-4 py-4 text-right">{brl(totalFrete)}<Pc v={pCel(totalFrete, totalPreco)} /></td>
                          <td className="px-4 py-4 text-right text-slate-500">{brl(totalFreteComprador)}</td>
                          <td className="px-4 py-4 text-right">{brl(totalImpostos)}<Pc v={pCel(totalImpostos, totalPreco)} /></td>
                          <td className="px-4 py-4 text-right">{brl(totalCusto)}<Pc v={pCel(totalCusto, totalPreco)} /></td>
                          <td className={`px-4 py-4 text-right ${cor(totalSobra)}`}>
                            <Tip titulo="Sobrou total" linhas={[["Venda", brl(totalPreco)], ["− Comissão", brl(totalTaxa)], ["− Frete", brl(totalFrete)], ["− Impostos", brl(totalImpostos)], ["− Custo", brl(totalCusto)], ["= Sobrou", brl(totalSobra)]]}>
                              {brl(totalSobra)}
                            </Tip>
                          </td>
                          <td className="px-4 py-4 text-right">
                            <Tip titulo="Margem de contribuição" linhas={[["Sobrou", brl(totalSobra)], ["÷ Venda", brl(totalPreco)]]}>{margemTotal != null ? pct(margemTotal) : "—"}</Tip>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <Tip titulo="ROI" linhas={[["Sobrou", brl(totalSobra)], ["÷ Custo", brl(totalCusto)]]}>{roiTotal != null ? pct(roiTotal) : "—"}</Tip>
                          </td>
                        </>
                      );
                    })()}
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Repasse = venda – comissão – frete (o que o marketplace libera). Sobrou = venda − comissão − frete − impostos − custo. Margem de contribuição = sobrou ÷ venda. Retorno sobre o investimento (ROI) = sobrou ÷ custo do produto.
          </p>
        </>
      )}
    </div>
  );
}

type TipLinha = [string, string];
// Balãozinho que explica de onde veio o número (aparece ao passar o mouse).
function Tip({ titulo, linhas, nota, children, className = "" }: { titulo: string; linhas?: TipLinha[]; nota?: string; children: ReactNode; className?: string }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className={`inline-block cursor-help ${className}`}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPos({ x: Math.min(r.left + r.width / 2, window.innerWidth - 170), y: r.top });
      }}
      onMouseLeave={() => setPos(null)}
    >
      {children}
      {pos && (
        <div
          className="pointer-events-none fixed z-[100] w-80 -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 px-3 py-2.5 text-left text-xs font-normal normal-case leading-snug text-white shadow-xl"
          style={{ left: Math.max(170, pos.x), top: pos.y - 8 }}
        >
          <div className="mb-1 font-semibold">{titulo}</div>
          {linhas?.map(([k, v], i) => (
            <div key={i} className="flex justify-between gap-3 font-mono text-[11px]">
              <span className="text-slate-300">{k}</span>
              <span>{v}</span>
            </div>
          ))}
          {nota && <div className="mt-1 text-slate-300">{nota}</div>}
        </div>
      )}
    </div>
  );
}

const pDe = (parte: number, base: number) => (base > 0 ? `${((parte / base) * 100).toFixed(1).replace(".", ",")}% do faturamento` : undefined);
const pCel = (parte: number, base: number) => (base > 0 && parte > 0 ? `${((parte / base) * 100).toFixed(1).replace(".", ",")}%` : null);
const Pc = ({ v }: { v: string | null }) => (v ? <div className="font-mono text-[11px] text-slate-500">{v}</div> : null);

function Resumo({ t, v, cls = "", sub }: { t: string; v: string; cls?: string; sub?: string }) {
  return (
    <div className="card">
      <div className="text-[13px] font-medium text-slate-500">{t}</div>
      <div className={`mt-1 text-2xl font-semibold ${cls}`}>{v}</div>
      {sub && <div className="mt-0.5 font-mono text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

type Parte = { nome: string; valor: number; cor: string };

// Para onde vai cada real do faturamento do período (pizza minimalista).
function Pizza({ total, partes }: { total: number; partes: Parte[] }) {
  const soma = partes.reduce((a, p) => a + p.valor, 0);
  const R = 70;
  const C = 2 * Math.PI * R;
  let acumulado = 0;
  return (
    <div className="card flex items-center gap-5">
      {soma > 0 ? (
        <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 180 180" className="h-40 w-40 -rotate-90" role="img" aria-label="Para onde vai o faturamento">
          {partes.map((p) => {
            const fatia = (p.valor / soma) * C;
            const el = <circle key={p.nome} cx="90" cy="90" r={R} fill="none" stroke={p.cor} strokeWidth="24" strokeDasharray={`${fatia} ${C - fatia}`} strokeDashoffset={-acumulado} />;
            acumulado += fatia;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold">{total > 0 ? pct((partes[partes.length - 1].valor / total) * 100) : "—"}</span>
          <span className="text-xs text-slate-500">sobrou</span>
        </div>
        </div>
      ) : (
        <p className="w-40 shrink-0 text-center text-sm text-slate-500">Sem vendas neste período.</p>
      )}
      <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
        {partes.map((p) => (
          <li key={p.nome} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.cor }} />
              <span className="truncate">{p.nome}</span>
            </span>
            <span className="shrink-0 font-mono text-xs text-slate-600">{total > 0 ? pct((p.valor / total) * 100) : "—"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
