"use client";

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, supabase } from "@/lib/supabase/client";
import { lojaAtual } from "@/lib/loja";
import { IndiceSku, chaveSku } from "@/lib/sku";
import { sincronizarVendas } from "@/lib/sincronizar";
import MarcaMP from "@/components/MarcaMP";
import FaixaMarketplaces from "@/components/FaixaMarketplaces";
import { filtrarPorCusto, passaBusca, totaisPorMarketplace } from "@/lib/pedidos-filtros";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";
import EtiquetaAfiliado from "@/components/EtiquetaAfiliado";
import { diaBrasilia, origemDoGrupo, situacaoAfiliado } from "@/lib/criador";
import EtiquetaEnvio from "@/components/EtiquetaEnvio";
import { ehSituacaoEnvio } from "@/lib/envio";
import type { SituacaoEnvio } from "@/lib/envio";
import PainelPedido, { guardarNotaLida } from "@/components/PainelPedido";
import type { RespostaNota } from "@/lib/nota-fiscal";
import SeletorPeriodo from "@/components/SeletorPeriodo";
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
  armazem: "sem_produto" | "sem_custo" | "com_custo"; // situação do produto da venda no armazém (para explicar a falta de custo)
  envio: SituacaoEnvio | null; // aguardando envio, despachado, entregue... (lido na sincronização)
  envioDetalhe: string;
  envioEm: string;
  nf: "lida" | "sem_nota" | null; // nota fiscal lida no marketplace (por enquanto, Mercado Livre)
  nfNumero: string;
  nfTotal: number;
  nfEm: string;
  cliente: string; // nome do cliente (da nota fiscal, quando lida, ou do marketplace)
};

type Chave = "preco" | "comissao" | "afiliado" | "frete" | "freteComprador" | "impostos" | "custo" | "sobra";

// Venda de um pedido que o marketplace cancelou depois de importado (tabela vendas_canceladas, só leitura)
type Cancelada = { id: string; mp: string; contaId: string; pedido: string; pack: string; sku: string; produto: string; qtd: number; preco: number; custo: number; vendidoEm: string; canceladoEm: string; motivo: string };
const dataHora = (iso: string) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "—";

// Ordenação da tabela: clique no título da coluna (1º clique: maior → menor; 2º: menor → maior; 3º: volta ao normal)
type ColOrdem = "data" | "produto" | "qtd" | "sku" | "uf" | "preco" | "repasse" | "comissao" | "afiliado" | "frete" | "freteComprador" | "impostos" | "custo" | "sobra" | "margem" | "roi";
// Nota fiscal na tabela: lida, sem nota no marketplace, lendo agora, ou não deu para ler
type EstadoNota = { nf: "lida" | "sem_nota"; numero: string; total: number; cliente?: string } | "lendo" | "erro";
const estadoDaResposta = (r: RespostaNota): EstadoNota =>
  r.ok
    ? { nf: "lida", numero: r.nota.numero, total: r.nota.total, cliente: r.nota.destinatario ?? "" }
    : r.motivo === "sem_nota"
      ? { nf: "sem_nota", numero: "", total: 0 }
      : "erro";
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
  qtd: "quantidade",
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
// Filtro de origem: "afiliado" pega tudo que teve comissão de afiliado ou criador identificado; "sem_arroba" pega as vendas de afiliado
// da TikTok em que o @ do criador não está confirmado (nenhum @, aguardando a TikTok fechar o dia, ou só palpite)
const passaEnvio = (e: SituacaoEnvio | null, f: string) =>
  f === "todos" || (f === "sem" ? !e : f === "nao_entregue" ? e === "nao_entregue" || e === "devolucao" : e === f);
const passaOrigem = (l: { mp: string; origem: string; afiliado: number; criador: string; data?: string }, f: string) =>
  f === "todas" ||
  (f === "loja"
    ? l.afiliado <= 0 && !l.criador && !l.origem
    : f === "afiliado"
      ? l.afiliado > 0 || !!l.criador
      : f === "sem_arroba"
        ? ["sem", "aguardando", "provavel"].includes(situacaoAfiliado(l).criadorTipo)
        : l.origem === f);
const soma = (l: Linha[], k: Chave) => l.reduce((a, x) => a + x[k], 0);
// Valor sem "R$" para a tabela caber em uma linha (o título avisa que é em R$)
const num = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  const caixa = "h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#0A3342]";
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
  const [filtroOrigem, setFiltroOrigem] = useState<"todas" | "loja" | "afiliado" | "sem_arroba" | "live" | "video" | "anuncio" | "amostra">("todas");
  // Situação de envio: "nao_entregue" junta não entregue e devolução; "sem" = o marketplace ainda não informou
  const [filtroEnvio, setFiltroEnvio] = useState<"todos" | "aguardando" | "despachado" | "entregue" | "nao_entregue" | "cancelado" | "sem">("todos");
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
  async function sondarNotaAmostra(tipo: "amostras" | "pedidos") {
    setSondaNota({ rodando: true, texto: "" });
    try {
      const { accounts } = await apiFetch<{ accounts: { shop_id: string; shop_name: string | null }[] }>("/api/tiktok/accounts");
      const partes: string[] = [];
      for (const c of accounts ?? []) {
        const r = await apiFetch<unknown>("/api/tiktok/pedidos/amostra-sonda", { method: "POST", body: JSON.stringify({ shop_id: c.shop_id, days: 30, tipo }) });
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
  const [aberto, setAberto] = useState<string | null>(null); // pedido aberto no painel lateral
  const [retornoCusto, setRetornoCusto] = useState<{ ok: boolean; texto: string } | null>(null); // resposta do último "Salvar custo", mostrada no painel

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
    setRetornoCusto(null);
    const unit = Number(custoManual.replace(/\./g, "").replace(",", "."));
    if (!(unit > 0)) {
      setErro("Informe o custo de 1 unidade (maior que zero).");
      setRetornoCusto({ ok: false, texto: "Informe o custo de 1 unidade (maior que zero)." });
      return;
    }
    // O campo pede o custo de UMA peça; a venda guarda o custo total (peça × quantidade)
    const v = Math.round(unit * Math.max(1, l.qtd) * 100) / 100;
    setSalvando(true);
    try {
      const r = await apiFetch<{ produto?: string; sku?: string | null; editado?: boolean }>("/api/vendas/custo", { method: "POST", body: JSON.stringify({ sale_id: l.id, custo: v, senha }) });
      const texto = r.editado
        ? "Custo da venda alterado. O custo do produto no armazém não foi mexido."
        : r.produto === "sim"
        ? `Custo salvo na venda e também no produto ${r.sku ?? ""} do armazém.`
        : r.produto === "ja_tinha_custo"
        ? `Custo salvo na venda. O produto ${r.sku ?? ""} já tinha custo no armazém, então ele não foi alterado.`
        : "Custo salvo na venda. Não achei produto do armazém ligado a ela (ligue em Anúncios Marketplace para atualizar o custo do produto).";
      setAviso(texto);
      setRetornoCusto({ ok: true, texto });
      setEditId(null);
      setCustoManual("");
      setSenha("");
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
      setRetornoCusto({ ok: false, texto: mensagemErro(e) });
    } finally {
      setSalvando(false);
    }
  }

  // Só a consulta mais recente vale: o calendário único troca as datas duas vezes seguidas (data inicial e depois a final), e a primeira,
  // se terminasse por último, apagaria o resultado da segunda.
  const seqCarga = useRef(0);
  const [canceladas, setCanceladas] = useState<Cancelada[]>([]);
  const [verCancelados, setVerCancelados] = useState(false);
  const carregar = useCallback(async () => {
    const minha = ++seqCarga.current;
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
        if (minha !== seqCarga.current) return; // já pediram outro período
        if (r.error) throw new Error(r.error.message);
        vendas.push(...((r.data ?? []) as Sale[]));
        if ((r.data ?? []).length < 1000) break;
      }
      let cq = supabase.from("vendas_canceladas").select("id, marketplace_id, ml_user_id, order_number, pack_id, sku, title, quantity, sale_price, cost_price, sold_at, cancelled_at, motivo");
      cq = buscaAtiva
        ? cq.or(`order_number.ilike.%${buscaAtiva}%,pack_id.ilike.%${buscaAtiva}%,title.ilike.%${buscaAtiva}%,sku.ilike.%${buscaAtiva}%`)
        : cq.gte("sold_at", inicio).lte("sold_at", fim);
      const [a, pr, rc] = await Promise.all([
        supabase.from("listings").select("id, title, ml_user_id"),
        supabase.from("products").select("id, sku, cost_price"),
        cq.order("sold_at", { ascending: false }).limit(2000),
      ]);
      if (minha !== seqCarga.current) return;
      const titulos = new Map<string, string>((a.data ?? []).map((x: { id: string; title: string }) => [x.id, x.title]));
      const skus = new Map<string, string>((pr.data ?? []).map((x: { id: string; sku: string }) => [x.id, x.sku]));
      // Produto do armazém de cada venda: o ligado à venda ou, se não houver, o do mesmo SKU
      const custoProduto = new Map<string, number>((pr.data ?? []).map((x: { id: string; cost_price: number | null }) => [x.id, Number(x.cost_price) || 0]));
      const indiceArmazem = new IndiceSku<string>();
      (pr.data ?? []).forEach((x: { id: string; sku: string | null; cost_price: number | null }) => indiceArmazem.add(x.sku, x.id, Number(x.cost_price) > 0 ? 1 : 0));
      // Venda antiga sem a conta gravada: usa a conta do anúncio
      const contaDoAnuncio = new Map<string, string>((a.data ?? []).filter((x: { ml_user_id?: string | null }) => x.ml_user_id).map((x: { id: string; ml_user_id: string }) => [x.id, x.ml_user_id]));
      // Sem a tabela de cancelados (ou sem acesso), a parte Cancelados só não aparece
      type LinhaCancelada = { id: string; marketplace_id: string | null; ml_user_id: string | null; order_number: string | null; pack_id: string | null; sku: string | null; title: string | null; quantity: number | null; sale_price: number | null; cost_price: number | null; sold_at: string | null; cancelled_at: string | null; motivo: string | null };
      setCanceladas(
        rc.error
          ? []
          : ((rc.data ?? []) as LinhaCancelada[]).map((c) => ({
              id: c.id,
              mp: c.marketplace_id || "mercado_livre",
              contaId: c.ml_user_id || "",
              pedido: c.order_number || "—",
              pack: c.pack_id || "",
              sku: c.sku || "",
              produto: c.title || "—",
              qtd: Math.max(Number(c.quantity) || 1, 1),
              preco: Number(c.sale_price) || 0,
              custo: Number(c.cost_price) || 0,
              vendidoEm: c.sold_at || "",
              canceladoEm: c.cancelled_at || "",
              motivo: c.motivo || "Cancelado pelo marketplace",
            }))
      );
      setLinhas(
        vendas.map((s) => {
          const preco = Number(s.sale_price) || 0;
          const custo = Number(s.cost_price) || 0;
          const sobra = Number(s.profit) || 0;
          const skuVenda = s.sku || (s.product_id && skus.get(s.product_id)) || "";
          const prodId = (s.product_id && custoProduto.has(s.product_id) ? s.product_id : null) || (skuVenda ? indiceArmazem.get(skuVenda) ?? null : null);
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
            envio: ehSituacaoEnvio(s.envio_status) ? s.envio_status : null,
            envioDetalhe: s.envio_detalhe || "",
            envioEm: s.envio_em || "",
            nf: s.nf_status === "lida" || s.nf_status === "sem_nota" ? s.nf_status : null,
            nfNumero: s.nf_numero || "",
            nfTotal: Number(s.nf_total) || 0,
            nfEm: s.nf_em || "",
            cliente: s.cliente_nome || "",
            impostos: Number(s.tax_amount) || 0,
            custo,
            sobra,
            manual: !!s.cost_manual,
            margem: preco > 0 ? (sobra / preco) * 100 : 0,
            roi: custo > 0 ? (sobra / custo) * 100 : null,
            armazem: !prodId ? "sem_produto" : (custoProduto.get(prodId) ?? 0) > 0 ? "com_custo" : "sem_custo",
          };
        })
      );
    } catch (e) {
      if (minha !== seqCarga.current) return;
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
    return (linhas ?? []).filter(
      (l) => (!mpSel || l.mp === mpSel) && (lojaSel.length === 0 || lojaSel.includes(l.contaId)) && passaBusca(l, q) && passaOrigem(l, filtroOrigem) && passaEnvio(l.envio, filtroEnvio),
    );
  }, [linhas, busca, lojaSel, mpSel, filtroOrigem, filtroEnvio]);
  // Quantos pedidos em cada situação de envio, com os outros filtros (para o seletor de Envio)
  const contagemEnvio = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const porPedido = new Map<string, SituacaoEnvio | null>();
    (linhas ?? []).forEach((l) => {
      if ((mpSel && l.mp !== mpSel) || (lojaSel.length > 0 && !lojaSel.includes(l.contaId)) || !passaBusca(l, q) || !passaOrigem(l, filtroOrigem)) return;
      porPedido.set(l.pack || l.pedido, l.envio);
    });
    const c = { aguardando: 0, despachado: 0, entregue: 0, nao_entregue: 0, cancelado: 0, sem: 0 };
    porPedido.forEach((e) => {
      if (!e) c.sem++;
      else if (e === "devolucao" || e === "nao_entregue") c.nao_entregue++;
      else c[e]++;
    });
    return c;
  }, [linhas, busca, lojaSel, mpSel, filtroOrigem]);
  // Pedidos (um pedido pode ter vários itens) que ainda têm alguma venda sem custo
  const pedidosSemCusto = useMemo(() => new Set(baseFiltrada.filter((l) => l.custo === 0).map((l) => l.pack || l.pedido)).size, [baseFiltrada]);
  // Por que faltam custos: produto fora do armazém, produto no armazém sem custo, ou custo já cadastrado (falta reprocessar)
  const motivosSemCusto = useMemo(() => {
    const porPedido = new Map<string, number>();
    baseFiltrada.forEach((l) => {
      if (l.custo !== 0) return;
      const k = l.pack || l.pedido;
      const peso = l.armazem === "sem_produto" ? 2 : l.armazem === "sem_custo" ? 1 : 0;
      porPedido.set(k, Math.max(porPedido.get(k) ?? -1, peso));
    });
    const c = [0, 0, 0];
    porPedido.forEach((v) => (c[v] += 1));
    return { reprocessar: c[0], semCusto: c[1], semProduto: c[2] };
  }, [baseFiltrada]);
  // SKUs que vieram nos pedidos sem custo e não existem no armazém: dá para cadastrar daqui
  type SemCadastro = { chave: string; sku: string; nome: string; pedidos: number; unidades: number };
  const semCadastro = useMemo(() => {
    const m = new Map<string, { chave: string; sku: string; nome: string; pedidos: Set<string>; unidades: number }>();
    const semSku = new Set<string>();
    baseFiltrada.forEach((l) => {
      if (l.custo !== 0 || l.armazem !== "sem_produto") return;
      const k = chaveSku(l.sku);
      if (!k) return void semSku.add(l.pack || l.pedido);
      const e = m.get(k) ?? { chave: k, sku: l.sku.trim(), nome: l.produto === "—" ? "" : l.produto, pedidos: new Set<string>(), unidades: 0 };
      e.pedidos.add(l.pack || l.pedido);
      e.unidades += l.qtd;
      m.set(k, e);
    });
    const itens: SemCadastro[] = Array.from(m.values())
      .map((e) => ({ chave: e.chave, sku: e.sku, nome: e.nome, pedidos: e.pedidos.size, unidades: e.unidades }))
      .sort((a, b) => b.pedidos - a.pedidos || a.sku.localeCompare(b.sku));
    return { itens, semSku: semSku.size };
  }, [baseFiltrada]);
  const [verCadastro, setVerCadastro] = useState(false);
  const [cadastro, setCadastro] = useState<Record<string, { marcado: boolean; nome: string; custo: string }>>({});
  const [cadastrando, setCadastrando] = useState(false);
  const linhaCadastro = (x: SemCadastro) => cadastro[x.chave] ?? { marcado: true, nome: x.nome, custo: "" };
  const mudarCadastro = (x: SemCadastro, mudanca: Partial<{ marcado: boolean; nome: string; custo: string }>) =>
    setCadastro((c) => ({ ...c, [x.chave]: { ...linhaCadastro(x), ...mudanca } }));
  async function cadastrarNoArmazem() {
    setErro("");
    setAviso("");
    const escolhidos = semCadastro.itens.filter((x) => linhaCadastro(x).marcado);
    if (!escolhidos.length) return setErro("Marque pelo menos um produto para cadastrar.");
    const registros: { sku: string; name: string; cost_price: number }[] = [];
    for (const x of escolhidos) {
      const c = linhaCadastro(x);
      const nome = c.nome.trim() || x.sku;
      const txt = c.custo.trim();
      const custo = txt ? Number(txt.replace(/R\$/gi, "").replace(/\./g, "").replace(",", ".").trim()) : 0;
      if (!Number.isFinite(custo) || custo < 0) return setErro(`Custo inválido no SKU ${x.sku}: use só números, como 39,90.`);
      registros.push({ sku: x.sku, name: nome, cost_price: Math.round(custo * 100) / 100 });
    }
    setCadastrando(true);
    try {
      const loja = await lojaAtual();
      if (!loja) throw new Error("Sua sessão expirou. Entre de novo para cadastrar.");
      const agora = new Date().toISOString();
      for (let i = 0; i < registros.length; i += 200) {
        // Nunca sobrescreve um produto que já exista com o mesmo SKU
        const r = await supabase
          .from("products")
          .upsert(
            registros.slice(i, i + 200).map((x) => ({ store_id: loja, sku: x.sku, name: x.name, cost_price: x.cost_price, stock_qty: 0, cost_updated_at: agora })),
            { onConflict: "store_id,sku", ignoreDuplicates: true }
          );
        if (r.error) throw new Error(r.error.message);
      }
      const comCusto = registros.filter((x) => x.cost_price > 0).length;
      setVerCadastro(false);
      setCadastro({});
      if (comCusto > 0) {
        // Os pedidos recebem o custo atual dos produtos recém-cadastrados
        await reprocessarSemCusto([]);
        setAviso(
          `${registros.length} ${registros.length === 1 ? "produto cadastrado" : "produtos cadastrados"} no armazém e pedidos reprocessados.` +
            (comCusto < registros.length ? ` ${registros.length - comCusto} entraram sem custo: preencha em Produtos armazém e use Reprocessar sem custo.` : "")
        );
      } else {
        await carregar();
        setAviso(`${registros.length} ${registros.length === 1 ? "produto cadastrado" : "produtos cadastrados"} no armazém, sem custo. Preencha o custo em Produtos armazém e use Reprocessar sem custo.`);
      }
    } catch (e) {
      setErro("Não consegui cadastrar os produtos. " + mensagemErro(e));
    } finally {
      setCadastrando(false);
    }
  }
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
        origem: origemDoGrupo(itens.map((i) => i.origem)),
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
        case "qtd":
          return g.itens.reduce((t, i) => t + i.qtd, 0);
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
      <th className={`sticky z-20 bg-white shadow-[0_1px_0_#e2e8f0] ${espaco} ${direita ? "text-right" : ""}`} style={{ top: 0 }} title={dica} aria-sort={ativa ? (ordem.dir === "asc" ? "ascending" : "descending") : "none"}>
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
  // Na ordem por data (padrão), a lista vem separada por dia com subtotal; ordenada por outra coluna, vem numa lista só
  // Páginas: com muitos pedidos (ex.: o mês todo), a lista vem dividida; o resumo de cima e o total do rodapé são sempre do período inteiro
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(50);
  const caixaTabela = useRef<HTMLDivElement>(null);
  const listaCelular = useRef<HTMLDivElement>(null);
  useEffect(() => setPagina(1), [de, ate, busca, buscaAtiva, mpSel, lojaSel, filtroOrigem, filtroEnvio, filtroCusto, ordem.col, ordem.dir, porPagina]);
  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicioPagina = (paginaAtual - 1) * porPagina;
  const daPagina = useMemo(() => ordenados.slice(inicioPagina, inicioPagina + porPagina), [ordenados, inicioPagina, porPagina]);

  // Nota fiscal (Mercado Livre e Shopee): lê sozinho a nota dos pedidos da página que ainda não têm leitura guardada.
  // "Sem nota" é lido de novo depois de 6 horas (a nota costuma sair no envio). Cada pedido uma vez por visita.
  const [notasLidas, setNotasLidas] = useState<Record<string, EstadoNota>>({});
  const tentouNota = useRef(new Set<string>());
  useEffect(() => {
    const agora = Date.now();
    const faltam = daPagina
      .filter(
        (g) =>
          (g.mp === "mercado_livre" || g.mp === "shopee") &&
          !tentouNota.current.has(g.pedido) &&
          (g.nf == null || (g.nf === "sem_nota" && (!g.nfEm || agora - new Date(g.nfEm).getTime() > 6 * 3600 * 1000))),
      )
      .slice(0, 25);
    if (!faltam.length) return;
    faltam.forEach((g) => tentouNota.current.add(g.pedido));
    const marcar = (f: (g: Grupo, atual: EstadoNota | undefined) => EstadoNota | undefined) =>
      setNotasLidas((m) => {
        const n = { ...m };
        faltam.forEach((g) => {
          const e = f(g, n[g.pedido]);
          if (e) n[g.pedido] = e;
        });
        return n;
      });
    marcar((_, atual) => atual ?? "lendo");
    apiFetch<{ resultados?: { chave: string; r: RespostaNota }[] }>("/api/vendas/nota-fiscal", {
      method: "POST",
      body: JSON.stringify({ pedidos: faltam.map((g) => ({ chave: g.pedido, ids: g.itens.map((i) => i.id) })) }),
    })
      .then((res) => {
        const porChave = new Map<string, RespostaNota>();
        (res.resultados ?? []).forEach((x) => porChave.set(x.chave, x.r));
        faltam.forEach((g) => {
          const r = porChave.get(g.pedido);
          if (r) guardarNotaLida(g.itens.map((i) => i.id), r);
        });
        marcar((g) => {
          const r = porChave.get(g.pedido);
          return r ? estadoDaResposta(r) : "erro";
        });
      })
      .catch(() => marcar((_, atual) => (atual === "lendo" ? "erro" : atual)));
  }, [daPagina]);
  const irParaPagina = (n: number) => {
    setPagina(Math.min(Math.max(1, n), totalPaginas));
    caixaTabela.current?.scrollTo({ top: 0 });
    caixaTabela.current?.scrollIntoView({ block: "nearest" });
    listaCelular.current?.scrollIntoView({ block: "start" });
  };

  // Na ordem por data (padrão), a lista vem separada por dia com subtotal; ordenada por outra coluna, vem numa lista só.
  // O cabeçalho e o subtotal de cada dia somam o dia inteiro, mesmo quando ele continua em outra página.
  type Grupo = (typeof grupos)[number];
  const blocos = useMemo(() => {
    const somaDia = (lista: Grupo[]) =>
      lista.reduce(
        (t, g) => ({
          n: t.n + 1,
          un: t.un + g.itens.reduce((u, i) => u + i.qtd, 0),
          preco: t.preco + g.preco,
          comissao: t.comissao + g.comissao,
          afiliado: t.afiliado + g.afiliado,
          frete: t.frete + g.frete,
          freteComprador: t.freteComprador + g.freteComprador,
          impostos: t.impostos + g.impostos,
          custo: t.custo + g.custo,
          sobra: t.sobra + g.sobra,
        }),
        { n: 0, un: 0, preco: 0, comissao: 0, afiliado: 0, frete: 0, freteComprador: 0, impostos: 0, custo: 0, sobra: 0 },
      );
    const fimPagina = inicioPagina + porPagina;
    if (ordem.col !== "data") return [{ chave: "todos", titulo: "", lista: daPagina, t: somaDia(daPagina), antes: false, depois: false }];
    const hojeStr = hojeBR();
    const ontem = somarDias(hojeStr, -1);
    const diaInteiro = new Map<string, { todos: Grupo[]; primeiro: number; ultimo: number }>();
    ordenados.forEach((g, idx) => {
      const d = diaBrasilia(g.data);
      const e = diaInteiro.get(d);
      if (e) {
        e.todos.push(g);
        e.ultimo = idx;
      } else diaInteiro.set(d, { todos: [g], primeiro: idx, ultimo: idx });
    });
    const dias: string[] = [];
    const naPagina = new Map<string, Grupo[]>();
    daPagina.forEach((g) => {
      const d = diaBrasilia(g.data);
      const lista = naPagina.get(d);
      if (lista) lista.push(g);
      else {
        naPagina.set(d, [g]);
        dias.push(d);
      }
    });
    return dias.map((dia) => {
      const e = diaInteiro.get(dia) ?? { todos: naPagina.get(dia) ?? [], primeiro: inicioPagina, ultimo: inicioPagina };
      const data = new Date(`${dia}T12:00:00-03:00`);
      const nome = dia === hojeStr ? "Hoje" : dia === ontem ? "Ontem" : data.toLocaleDateString("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" });
      const titulo = `${nome.charAt(0).toUpperCase()}${nome.slice(1)} · ${data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: dia.slice(0, 4) === hojeStr.slice(0, 4) ? undefined : "numeric", timeZone: "America/Sao_Paulo" })}`;
      return { chave: dia, titulo, lista: naPagina.get(dia) ?? [], t: somaDia(e.todos), antes: e.primeiro < inicioPagina, depois: e.ultimo >= fimPagina };
    });
  }, [ordenados, daPagina, ordem.col, inicioPagina, porPagina]);
  const pedidoAberto = useMemo(() => (aberto ? grupos.find((g) => g.pedido === aberto) ?? null : null), [aberto, grupos]);

  const gruposCancelados = useMemo(() => {
    const m = new Map<string, { chave: string; mp: string; contaId: string; pedido: string; produtos: string[]; qtd: number; preco: number; custo: number; vendidoEm: string; canceladoEm: string; motivo: string }>();
    canceladas
      .filter((c) => (!mpSel || c.mp === mpSel) && (lojaSel.length === 0 || lojaSel.includes(c.contaId)))
      .forEach((c) => {
        const chave = `${c.mp}:${c.pack || c.pedido}`;
        const g = m.get(chave) ?? { chave, mp: c.mp, contaId: c.contaId, pedido: c.pack || c.pedido, produtos: [], qtd: 0, preco: 0, custo: 0, vendidoEm: c.vendidoEm, canceladoEm: c.canceladoEm, motivo: c.motivo };
        g.produtos.push(c.produto);
        g.qtd += c.qtd;
        g.preco += c.preco;
        g.custo += c.custo;
        if (c.canceladoEm > g.canceladoEm) g.canceladoEm = c.canceladoEm;
        m.set(chave, g);
      });
    return Array.from(m.values()).sort((x, y) => (y.canceladoEm || "").localeCompare(x.canceladoEm || ""));
  }, [canceladas, mpSel, lojaSel]);

  const totalFrete = soma(visiveis, "frete");
  const totalFreteComprador = soma(visiveis, "freteComprador");
  const totalUnidades = visiveis.reduce((t, l) => t + l.qtd, 0);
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
          <div className="flex flex-wrap items-center justify-end gap-2">
            <details className="relative">
              <summary className="btn-ghost cursor-pointer list-none select-none">Mais ações ▾</summary>
              <div className="absolute right-0 z-30 mt-2 w-72 space-y-1 rounded-xl border border-slate-200 bg-white p-2 text-left shadow-lg">
                <p className="px-2 pb-1 pt-1 text-xs font-medium text-slate-500">Reprocessar</p>
                <button className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50" onClick={() => setModalLojas("sem_custo")} disabled={reprocessando || reprocessandoCustos} title="Só nas vendas do período que estão sem custo: aplica o custo atual de cada produto no armazém">
                  {reprocessandoCustos && progresso.startsWith("Analisando") ? "Buscando custos…" : "Reprocessar sem custo"}
                </button>
                <button className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50" onClick={() => setModalLojas("custos")} disabled={reprocessando || reprocessandoCustos} title="Recalcula o custo das vendas do período com o custo cadastrado na data de cada venda">
                  {reprocessandoCustos ? "Reprocessando custos…" : "Reprocessar custos"}
                </button>
                <p className="px-2 pb-1 pt-2 text-xs font-medium text-slate-500">Diagnóstico</p>
                <button className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50" onClick={() => sondarNotaAmostra("amostras")} disabled={sondaNota.rodando} title="Teste: procura a nota fiscal (chave e valor) nos pedidos de amostra da TikTok dos últimos 30 dias">
                  {sondaNota.rodando ? "Procurando…" : "Testar nota das amostras"}
                </button>
                <button className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50" onClick={() => sondarNotaAmostra("pedidos")} disabled={sondaNota.rodando} title="Teste: procura a nota fiscal (chave e valor) nos pedidos normais da TikTok Shop já enviados">
                  {sondaNota.rodando ? "Procurando…" : "Testar nota dos pedidos (TikTok)"}
                </button>
              </div>
            </details>
            <button className="btn" onClick={() => setModalLojas("pedidos")} disabled={reprocessando || reprocessandoCustos}>
              {reprocessando ? "Reprocessando…" : "Reprocessar pedidos"}
            </button>
          </div>
          {sondaNota.texto && (
            <details open className="w-full max-w-3xl rounded border border-slate-200 bg-white p-2 text-xs text-slate-700">
              <summary className="cursor-pointer font-medium">Resultado do teste da nota (TikTok)</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all">{sondaNota.texto}</pre>
            </details>
          )}
          {progresso && (
            <div className="w-80 max-w-full">
              {fracaoProg != null && (
                <div className="mb-1 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracaoProg * 100)}>
                    <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${Math.max(3, fracaoProg * 100)}%` }} />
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
        <div className="w-full">
          <label className="label">Datas</label>
          {/* Um calendário só (igual ao dos Afiliados): toca na data inicial e depois na final. Os atalhos ficam ao lado do campo; o calendário abre embaixo dos dois */}
          <SeletorPeriodo
            className="w-full lg:w-[38rem]"
            de={de}
            ate={ate}
            max={hoje}
            onChange={atalho}
            acao={
              <div className="flex flex-wrap gap-1.5">
                {[
                  ["Hoje", hoje, hoje],
                  ["Ontem", somarDias(hoje, -1), somarDias(hoje, -1)],
                  ["7 dias", somarDias(hoje, -6), hoje],
                  ["30 dias", somarDias(hoje, -29), hoje],
                  ["Este mês", primeiroDoMes(), hoje],
                ].map(([nome, a, b]) => (
                  <button key={nome} type="button" className={`whitespace-nowrap rounded-md border px-1.5 py-2 text-[13px] min-[380px]:px-2 sm:px-3 sm:text-sm ${de === a && ate === b ? "border-brand bg-brand-light text-brand" : "border-slate-200 text-slate-700 hover:bg-slate-100"}`} onClick={() => atalho(a, b)}>
                    {nome}
                  </button>
                ))}
              </div>
            }
          />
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
            <option value="sem_arroba">Afiliado sem @ (aguardando ou palpite)</option>
            <option value="live">LIVE</option>
            <option value="video">Vídeo</option>
            <option value="anuncio">Anúncio</option>
            <option value="amostra">Amostra (TikTok, R$ 0)</option>
          </select>
        </div>
        <div>
          <label className="label">Envio</label>
          <select className={`input ${filtroEnvio !== "todos" ? "!border-brand !text-brand" : ""}`} value={filtroEnvio} onChange={(e) => setFiltroEnvio(e.target.value as typeof filtroEnvio)}>
            <option value="todos">Todos</option>
            <option value="aguardando">Aguardando envio ({contagemEnvio.aguardando})</option>
            <option value="despachado">Despachado ({contagemEnvio.despachado})</option>
            <option value="entregue">Entregue ({contagemEnvio.entregue})</option>
            <option value="nao_entregue">Não entregue ou devolução ({contagemEnvio.nao_entregue})</option>
            {(contagemEnvio.cancelado > 0 || filtroEnvio === "cancelado") && <option value="cancelado">Cancelamento em andamento ({contagemEnvio.cancelado})</option>}
            <option value="sem">Sem informação ({contagemEnvio.sem})</option>
          </select>
        </div>
        <div className="min-w-[240px] flex-1">
          <label className="label">Buscar (nº do pedido, produto, SKU ou UF)</label>
          <input className="input" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ex.: 2000012345, jaqueta, SP" />
          {busca.trim() && <div className="mt-1 text-[11px] text-slate-500">Pesquisando em todas as datas, ignorando o filtro de período.</div>}
        </div>
      </div>

      <ResumoPeriodo
        pedidos={grupos.length}
        faturamento={totalPreco}
        sobra={totalSobra}
        margem={margemTotal}
        roi={roiTotal}
        partes={[
          // Cores validadas para daltonismo na ordem da barra (laranja, azul, rosa, amarelo, verde-água)
          { nome: "Custo dos produtos", valor: totalCusto, cor: "#f47230" },
          { nome: "Taxa do marketplace", valor: totalTaxa, cor: "#257de0" },
          { nome: "Frete pago por você", valor: totalFrete, cor: "#ee7fac" },
          { nome: "Impostos", valor: totalImpostos, cor: "#f2a600" },
          { nome: "Sobrou", valor: Math.max(0, totalSobra), cor: "#00b894" },
        ]}
        freteComprador={totalFreteComprador}
      />

      <FaixaMarketplaces itens={totaisMp} selecionado={mpSel} onEscolher={escolherMarketplace} />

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
                    Você tem <b>{pedidosSemCusto} {pedidosSemCusto === 1 ? "pedido" : "pedidos"}</b> sem ter informado o custo, então o lucro {pedidosSemCusto === 1 ? "dele aparece" : "deles aparece"} maior que o real
                    {(() => {
                      const partes: ReactNode[] = [];
                      const p = (n: number) => (n === 1 ? "pedido" : "pedidos");
                      if (motivosSemCusto.semProduto > 0)
                        partes.push(
                          <span key="sp">
                            <b>{motivosSemCusto.semProduto}</b> {p(motivosSemCusto.semProduto)} sem o produto cadastrado no armazém
                          </span>
                        );
                      if (motivosSemCusto.semCusto > 0)
                        partes.push(
                          <span key="sc">
                            <b>{motivosSemCusto.semCusto}</b> com o produto no armazém, mas sem custo nele
                          </span>
                        );
                      if (motivosSemCusto.reprocessar > 0)
                        partes.push(
                          <span key="rp">
                            <b>{motivosSemCusto.reprocessar}</b> com custo no armazém (é só reprocessar)
                          </span>
                        );
                      return partes.length ? (
                        <>
                          :{" "}
                          {partes.map((x, i) => (
                            <Fragment key={i}>
                              {i > 0 ? (i === partes.length - 1 ? " e " : ", ") : ""}
                              {x}
                            </Fragment>
                          ))}
                          .{" "}
                        </>
                      ) : (
                        ". "
                      );
                    })()}
                    Informe o custo na linha ou ligue o anúncio a um produto em Produtos &gt; Anúncios Marketplace e reprocesse os pedidos.
                  </>
                ) : (
                  <>Nenhum pedido sem custo neste período.</>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {semCadastro.itens.length > 0 && (
                  <button className={verCadastro ? "btn" : "btn-ghost"} onClick={() => setVerCadastro(!verCadastro)} aria-expanded={verCadastro} aria-controls="cadastro-armazem">
                    Cadastrar no armazém ({semCadastro.itens.length} {semCadastro.itens.length === 1 ? "SKU" : "SKUs"})
                  </button>
                )}
                <button className={soSemCusto ? "btn" : "btn-ghost"} onClick={() => setSoSemCusto(!soSemCusto)}>
                  {soSemCusto ? "Mostrar todos os pedidos" : "Ver só pedidos sem custo"}
                </button>
              </div>
            </div>
          )}

          {verCadastro && semCadastro.itens.length > 0 && (
            <section id="cadastro-armazem" aria-labelledby="cadastro-armazem-titulo" className="card space-y-3">
              <div>
                <h2 id="cadastro-armazem-titulo" className="text-base font-semibold text-slate-900">
                  Cadastrar no armazém os produtos que faltam
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Estes SKUs vieram nos pedidos sem custo e não existem no armazém. Confira o nome e informe o custo de 1 unidade (para kit, o custo do kit inteiro: custo da peça × quantidade). Com custo, os pedidos são reprocessados e recebem o custo logo em seguida.
                </p>
              </div>
              <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Marcar todos"
                          checked={semCadastro.itens.every((x) => linhaCadastro(x).marcado)}
                          onChange={(e) => {
                            const v = e.target.checked;
                            setCadastro((c) => {
                              const novo = { ...c };
                              semCadastro.itens.forEach((x) => (novo[x.chave] = { ...(c[x.chave] ?? { marcado: true, nome: x.nome, custo: "" }), marcado: v }));
                              return novo;
                            });
                          }}
                        />
                      </th>
                      <th className="px-3 py-2 font-medium">SKU</th>
                      <th className="px-3 py-2 font-medium">Nome no armazém</th>
                      <th className="px-3 py-2 font-medium">Custo de 1 un.</th>
                      <th className="px-3 py-2 text-right font-medium">Nos pedidos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {semCadastro.itens.map((x) => {
                      const c = linhaCadastro(x);
                      return (
                        <tr key={x.chave} className="border-t border-slate-100">
                          <td className="px-3 py-2">
                            <input type="checkbox" aria-label={`Cadastrar o SKU ${x.sku}`} checked={c.marcado} onChange={(e) => mudarCadastro(x, { marcado: e.target.checked })} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-700">{x.sku}</td>
                          <td className="px-3 py-2">
                            <input className="input !py-1.5" aria-label={`Nome do produto ${x.sku}`} value={c.nome} onChange={(e) => mudarCadastro(x, { nome: e.target.value })} disabled={!c.marcado} />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              className="input !w-28 !py-1.5 tabular-nums"
                              inputMode="decimal"
                              placeholder="0,00"
                              aria-label={`Custo de 1 unidade do SKU ${x.sku}`}
                              value={c.custo}
                              onChange={(e) => mudarCadastro(x, { custo: e.target.value })}
                              disabled={!c.marcado}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-600">
                            {x.pedidos} {x.pedidos === 1 ? "pedido" : "pedidos"} · {x.unidades} un.
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {semCadastro.semSku > 0 && (
                <p className="text-xs text-slate-500">
                  {semCadastro.semSku} {semCadastro.semSku === 1 ? "pedido não tem" : "pedidos não têm"} SKU: ligue o anúncio a um produto em Produtos &gt; Anúncios Marketplace.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={cadastrarNoArmazem} disabled={cadastrando || reprocessandoCustos}>
                  {cadastrando
                    ? "Cadastrando…"
                    : `Cadastrar ${semCadastro.itens.filter((x) => linhaCadastro(x).marcado).length} no armazém`}
                </button>
                <button className="btn-ghost" onClick={() => setVerCadastro(false)} disabled={cadastrando}>
                  Cancelar
                </button>
                <span className="text-xs text-slate-500">Produto sem custo entra com custo zero; dá para completar depois em Produtos armazém.</span>
              </div>
            </section>
          )}

          {(ordem.col !== ORDEM_PADRAO.col || ordem.dir !== ORDEM_PADRAO.dir) && (
            <p className="text-sm text-slate-600">
              Ordenado por <b>{NOME_COLUNA[ordem.col]}</b> ({sentido(ordem)}).{" "}
              <button type="button" className="font-medium text-brand underline" onClick={ordemNormal}>
                Voltar para os mais recentes
              </button>
            </p>
          )}
          <div ref={listaCelular} className="scroll-mt-4 space-y-2 md:hidden">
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
                {daPagina.map((l) => {
                  const it0 = l.itens[0];
                  const qtdT = l.itens.reduce((t, i) => t + i.qtd, 0);
                  const semCusto = l.custo <= 0;
                  const sit = situacaoAfiliado(l);
                  return (
                    <details key={l.id} className="card !p-3">
                      <summary className="flex cursor-pointer list-none items-center gap-2">
                        <MarcaMP mp={l.mp} />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="flex items-center gap-1.5 text-[12px]">
                            <span className="truncate font-mono font-semibold">{l.pedido}</span>
                            {nomeLoja(l.contaId) && <span className="shrink-0 rounded bg-brand-light px-1 py-0.5 text-[10px] font-semibold text-brand">{nomeLoja(l.contaId)}</span>}
                            {l.envio && <EtiquetaEnvio envio={l.envio} detalhe={l.envioDetalhe} em={l.envioEm} />}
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
                          </div>
                          {(sit.origem || sit.criador) && (
                            <div className="mt-1 flex min-w-0 text-[11px]">
                              <EtiquetaAfiliado venda={l} />
                            </div>
                          )}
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
                          ...(sit.origem ? [["Origem", sit.origem]] : []),
                          ...(sit.criadorCompleto ? [["Criador", sit.criadorCompleto]] : []),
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
          <p className="hidden text-xs text-slate-500 md:block">Valores em R$. Clique em um pedido para ver tudo dele e editar o custo.</p>
          <div ref={caixaTabela} className="card hidden max-h-[72vh] overflow-auto p-0 md:block [scrollbar-width:auto]">
            {!linhas ? (
              <p className="p-5 text-sm text-slate-500">Carregando…</p>
            ) : visiveis.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">Nenhum pedido neste período. Escolha outras datas ou reprocesse os pedidos.</p>
            ) : (
              <table className="w-full min-w-[1866px] table-fixed whitespace-nowrap text-[13px]">
                <colgroup>
                  <col style={{ width: "21.591%" }} />
                  <col style={{ width: "2.594%" }} />
                  <col style={{ width: "12.521%" }} />
                  <col style={{ width: "5.142%" }} />
                  <col style={{ width: "2.362%" }} />
                  <col style={{ width: "3.706%" }} />
                  <col style={{ width: "4.772%" }} />
                  <col style={{ width: "4.772%" }} />
                  <col style={{ width: "4.772%" }} />
                  <col style={{ width: "5.142%" }} />
                  <col style={{ width: "3.984%" }} />
                  <col style={{ width: "4.355%" }} />
                  <col style={{ width: "2.465%" }} />
                  <col style={{ width: "4.355%" }} />
                  <col style={{ width: "4.355%" }} />
                  <col style={{ width: "4.772%" }} />
                  <col style={{ width: "4.17%" }} />
                  <col style={{ width: "4.17%" }} />
                  <col style={{ width: "4.275%" }} />
                </colgroup>
                <thead>
                  <tr className="text-left text-[12px] font-medium text-slate-500">
                    {cab("data", "Pedido", "whitespace-nowrap py-3 pl-4 pr-2")}
                    {cab("qtd", "Qtd", "whitespace-nowrap px-2 py-3 text-center", false, "Unidades vendidas no pedido")}
                    {cab("produto", "Produto", "whitespace-nowrap px-2 py-3")}
                    {cab("sku", "SKU", "whitespace-nowrap px-2 py-3")}
                    {cab("uf", "UF", "whitespace-nowrap px-1.5 py-3")}
                    <th className="sticky z-20 whitespace-nowrap bg-white px-2 py-3 shadow-[0_1px_0_#e2e8f0]" style={{ top: 0 }} title="Situação do envio informada pelo marketplace">
                      Envio
                    </th>
                    {cab("preco", "Venda", "whitespace-nowrap px-2 py-3", true)}
                    {cab("repasse", "Repasse", "whitespace-nowrap px-2 py-3", true, "Venda – comissão – frete: o que o marketplace libera para você")}
                    {cab("comissao", "Comissão", "whitespace-nowrap px-2 py-3", true, "Comissão padrão do marketplace (sem a parte do afiliado)")}
                    {cab("afiliado", "Afiliado", "whitespace-nowrap px-2 py-3", true, "Comissão paga ao afiliado/criador e de onde veio a venda")}
                    {cab("frete", "Frete", "whitespace-nowrap px-2 py-3", true, "Frete pago por você")}
                    {cab("freteComprador", "Frete compr.", "whitespace-nowrap px-2 py-3", true, "Frete pago pelo comprador: informativo, não entra no lucro")}
                    <th className="sticky z-20 whitespace-nowrap bg-white px-1 py-3 text-center shadow-[0_1px_0_#e2e8f0]" style={{ top: 0 }} title="Nota fiscal do pedido, lida no Mercado Livre e na Shopee">
                      NF
                    </th>
                    {cab("impostos", "Impostos", "whitespace-nowrap px-2 py-3", true)}
                    {cab("custo", "Custo", "whitespace-nowrap px-2 py-3", true)}
                    {cab("sobra", "Sobrou", "whitespace-nowrap px-2 py-3", true)}
                    {cab("margem", "Margem", "whitespace-nowrap px-2 py-3", true, "Margem de contribuição: sobrou ÷ venda")}
                    {cab("roi", "ROI", "whitespace-nowrap py-3 pl-2 pr-4", true, "Retorno sobre o custo do produto: sobrou ÷ custo")}
                  </tr>
                </thead>
                {blocos.map((b) => (
                  <tbody key={b.chave}>
                    {b.titulo && (
                      <tr>
                        <td colSpan={18} className="border-t border-slate-200 bg-slate-50 px-4 py-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-[13px] font-semibold text-slate-800">
                              {b.titulo}
                              {b.antes ? " (continuação)" : ""}
                            </span>
                            <span className="text-xs text-slate-500">
                              {b.t.n} {b.t.n === 1 ? "pedido" : "pedidos"} · venda {brl(b.t.preco)} · sobrou {brl(b.t.sobra)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {b.lista.map((l) => {
                      const rep = l.preco - l.comissao - l.frete;
                      const plat = Math.max(0, l.comissao - l.afiliado);
                      const f = (n: number) => pCel(n, l.preco) ?? "—";
                      const loja = nomeLoja(l.contaId);
                      const qtdTotal = l.itens.reduce((t, i) => t + i.qtd, 0);
                      const quando = new Date(l.data).toLocaleString(
                        "pt-BR",
                        b.titulo
                          ? { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }
                          : { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" },
                      ).replace(",", "");
                      const sit = situacaoAfiliado(l);
                      const estNota = notasLidas[l.pedido];
                      const nomeCliente = (estNota && typeof estNota === "object" && estNota.cliente) || l.cliente;
                      return (
                        <tr key={l.id} onClick={() => { setAberto(l.pedido); setEditId(null); setRetornoCusto(null); }} className={`cursor-pointer border-t border-slate-100 ${aberto === l.pedido ? "bg-sky-50" : "hover:bg-slate-50"}`}>
                          <td className="py-2.5 pl-4 pr-2">
                            {/* Colunas fixas dentro da célula: número, copiar, loja e horário ficam alinhados de uma linha para outra */}
                            <div
                              className="grid items-center gap-x-3 overflow-hidden whitespace-nowrap"
                              style={{ gridTemplateColumns: `18px 8.5rem 24px 7.5rem ${b.titulo ? "2.75rem" : "5.25rem"}`, justifyContent: "start" }}
                            >
                              <MarcaMP mp={l.mp} tamanho={18} />
                              <button
                                type="button"
                                className="truncate text-left tabular-nums hover:underline"
                                title={`Pedido ${l.pedido}${l.pedidosML.length > 1 ? ` · pacote: ${l.pedidosML.join(", ")}` : ""}`}
                                aria-label={`Abrir o pedido ${l.pedido}`}
                              >
                                {l.pedido}
                              </button>
                              <span className="-ml-2">
                                <BotaoCopiar texto={l.pedido} rotulo={`Copiar o número do pedido ${l.pedido}`} />
                              </span>
                              <span className="truncate" title={loja ? `Loja ${loja}` : undefined}>
                                {loja}
                              </span>
                              <span className="tabular-nums">{quando}</span>
                            </div>
                            {nomeCliente && (
                              <div className="mt-0.5 truncate pl-[30px] text-xs text-slate-500" title={`Cliente: ${nomeCliente}`}>
                                {nomeCliente}
                              </div>
                            )}
                          </td>
                          <td className={`px-2 py-2.5 text-center tabular-nums ${qtdTotal > 1 ? "font-semibold text-amber-700" : ""}`} title={l.itens.length > 1 ? l.itens.map((i) => `${i.qtd}x ${i.sku || i.produto}`).join("\n") : undefined}>
                            {qtdTotal}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="truncate" title={l.itens.map((i) => `${i.qtd}x ${i.produto}`).join("\n")}>
                              {l.itens.map((i) => i.produto).join(" + ")}
                            </div>
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="truncate font-mono text-[11.5px] text-slate-600" title={l.itens.map((i) => i.sku).filter(Boolean).join(", ")}>
                              {l.itens.length > 1 ? `${l.itens.length} SKUs` : l.sku || "—"}
                            </div>
                          </td>
                          <td className="px-1.5 py-2.5 text-slate-600">{l.uf}</td>
                          <td className="px-1.5 py-2.5">
                            <EtiquetaEnvio envio={l.envio} detalhe={l.envioDetalhe} em={l.envioEm} />
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            <Tip titulo="Venda" nota={l.itens.length > 1 ? "Soma do preço dos itens do pacote (preço unitário × quantidade). Não inclui o frete que o comprador pagou." : "Preço do produto × quantidade vendida. Não inclui o frete que o comprador pagou."}>
                              {num(l.preco)}
                            </Tip>
                          </td>
                          <td className="px-2 py-2.5 text-right font-medium tabular-nums">
                            <Tip
                              titulo={`Repasse · ${NOME_MP[l.mp] ?? "Marketplace"}`}
                              linhas={[["Venda", brl(l.preco)], ["− Comissão" + (l.taxaFixa > 0 ? " + taxa fixa" : ""), brl(l.comissao)], ["− Frete (por sua conta)", brl(l.frete)], ["= Repasse", `${brl(rep)} · ${f(rep)}`]]}
                              nota={`Ainda não desconta imposto nem custo do produto. ${l.mp === "shopee" ? "Confere com o extrato do pedido na Shopee." : l.mp === "tiktok_shop" ? "Confere com o extrato financeiro do pedido na TikTok Shop (estimado até o pedido ser liquidado)." : "Confere com o “Total” do Detalhe do recebimento do Mercado Livre."}`}
                            >
                              {num(rep)}
                            </Tip>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            <Tip
                              titulo={`Comissão · ${NOME_MP[l.mp] ?? "Marketplace"}`}
                              linhas={
                                l.taxaFixa > 0
                                  ? [
                                      ["Comissão padrão", `${brl(l.comissaoPadrao)} · ${f(l.comissaoPadrao)}`],
                                      ["Taxa fixa", `${brl(l.taxaFixa)} · ${f(l.taxaFixa)}`],
                                      ["Demais taxas", `${brl(Math.max(0, plat - l.comissaoPadrao - l.taxaFixa))} · ${f(Math.max(0, plat - l.comissaoPadrao - l.taxaFixa))}`],
                                      ["Total cobrado", `${brl(plat)} · ${f(plat)}`],
                                    ]
                                  : [[`Cobrado ${l.mp === "shopee" || l.mp === "tiktok_shop" ? "pela" : "pelo"} ${NOME_MP[l.mp] ?? "marketplace"}`, brl(plat)], ["% da venda", f(plat)]]
                              }
                              nota={
                                l.mp === "shopee"
                                  ? "Tarifa da Shopee: comissão padrão (por faixa de preço) + taxa fixa por item + demais taxas do extrato (serviço adicional, transação…)."
                                  : l.mp === "tiktok_shop"
                                  ? "Tarifa da TikTok Shop: comissão (por faixa de preço, com o programa de frete grátis) + tarifa fixa por item. Vem do extrato financeiro do pedido quando a TikTok informa; senão, da tabela de taxas."
                                  : "Tarifa de venda do Mercado Livre (percentual + valor fixo por unidade, quando houver)."
                              }
                            >
                              {num(plat)}
                            </Tip>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            {l.afiliado > 0 || l.criador || l.origem ? (
                              <span className="inline-flex max-w-full items-center justify-end gap-1.5 overflow-hidden">
                                <EtiquetaAfiliado venda={l} parte="origem" />
                                <Tip
                                  titulo="Afiliado"
                                  linhas={[
                                    ["Comissão do afiliado", `${brl(l.afiliado)} · ${f(l.afiliado)}`],
                                    ["Origem", sit.origem || "não informada"],
                                    ["Criador", sit.criadorCompleto || "não identificado"],
                                  ]}
                                  nota={`Parte da comissão total que foi paga ao afiliado/criador. Já está dentro do que o marketplace cobrou (Repasse e Sobrou não mudam).${sit.criadorTipo === "certo" || !sit.dica ? "" : ` ${sit.dica}`}`}
                                >
                                  {l.afiliado > 0 ? num(l.afiliado) : "—"}
                                </Tip>
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            <Tip titulo="Frete pago por você" linhas={[["Frete (por sua conta)", brl(l.frete)], ["% da venda", f(l.frete)]]} nota="Em pacote com vários pedidos o frete é cobrado uma vez só.">
                              {num(l.frete)}
                            </Tip>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">
                            <Tip titulo="Frete pago pelo comprador" nota="Só informativo: esse valor não entra na conta do lucro.">
                              {num(l.freteComprador)}
                            </Tip>
                          </td>
                          <td className="px-1 py-2.5 text-center">
                            <SinalNota estado={notasLidas[l.pedido] ?? (l.nf ? { nf: l.nf, numero: l.nfNumero, total: l.nfTotal } : null)} mp={l.mp} />
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            <Tip titulo="Impostos" linhas={[["Imposto calculado", brl(l.impostos)], ["% da venda", f(l.impostos)]]} nota="Calculado pelo regime do CNPJ ligado ao anúncio (Simples Nacional ou Lucro Real), configurado em Configurações.">
                              {num(l.impostos)}
                            </Tip>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">
                            {l.custo > 0 ? (
                              <Tip
                                titulo="Custo do produto"
                                linhas={[
                                  ...(l.itens.length > 1 ? l.itens.map((i) => [`${i.qtd}x ${i.sku || i.produto.slice(0, 24)}`, i.custo > 0 ? `${i.qtd} × ${brl(i.custo / Math.max(1, i.qtd))} = ${brl(i.custo)}` : "sem custo"] as TipLinha) : []),
                                  ...(l.itens.length === 1 && l.itens[0].qtd > 1 ? [["Custo de 1 peça", brl(l.custo / l.itens[0].qtd)] as TipLinha, ["× Quantidade", String(l.itens[0].qtd)] as TipLinha] : []),
                                  ["Custo total da venda", brl(l.custo)],
                                  ["% da venda", f(l.custo)],
                                ]}
                                nota={`${l.manual ? "* Algum custo foi informado manualmente com a senha master." : "Custo cadastrado no Armazém na data da venda × unidades. Mudar o custo depois não altera esta venda."} Clique no pedido para editar.`}
                              >
                                {num(l.custo)}
                                {l.manual ? "*" : ""}
                                {l.pendente ? (
                                  <span className="ml-1 font-semibold text-amber-700" title="Algum item do pedido está sem custo">
                                    !
                                  </span>
                                ) : null}
                              </Tip>
                            ) : (
                              <span className="font-semibold text-amber-700">informar</span>
                            )}
                          </td>
                          <td className={`px-2 py-2.5 text-right font-semibold tabular-nums ${cor(l.sobra)}`}>
                            <Tip
                              titulo="Sobrou (lucro da venda)"
                              linhas={[["Venda", brl(l.preco)], ["− Comissão", brl(l.comissao)], ["− Frete", brl(l.frete)], ["− Impostos", brl(l.impostos)], ["− Custo", brl(l.custo)], ["= Sobrou", brl(l.sobra)]]}
                            >
                              {num(l.sobra)}
                            </Tip>
                          </td>
                          <td className={`px-2 py-2.5 text-right tabular-nums ${l.margem < 0 ? "text-red-700" : "text-slate-800"}`}>
                            <Tip
                              titulo="Margem de contribuição"
                              linhas={[
                                ...(l.itens.length > 1 ? l.itens.map((i) => [`${i.qtd}x ${i.sku || i.produto.slice(0, 24)}`, `${brl(i.sobra)} · ${pct(i.margem)}`] as TipLinha) : []),
                                ["Sobrou", brl(l.sobra)],
                                ["÷ Venda", brl(l.preco)],
                                ["= Margem total", pct(l.margem)],
                              ]}
                              nota={l.itens.length > 1 ? "Margem de cada item = o que sobrou do item ÷ preço do item. O frete do pacote entra no primeiro item." : "Quanto de cada R$ 100 vendidos virou lucro."}
                            >
                              {pct(l.margem)}
                            </Tip>
                          </td>
                          <td className={`py-2.5 pl-2 pr-4 text-right tabular-nums ${l.roi != null && l.roi < 0 ? "text-red-700" : "text-slate-800"}`}>
                            <Tip titulo="ROI: retorno sobre o investimento" linhas={[["Sobrou", brl(l.sobra)], ["÷ Custo do produto", brl(l.custo)], ["= ROI", l.roi == null ? "—" : pct(l.roi)]]} nota="Quanto você ganhou para cada R$ 100 investidos no produto. Sem custo cadastrado, não dá para calcular.">
                              {l.roi == null ? "—" : pct(l.roi)}
                            </Tip>
                          </td>
                        </tr>
                      );
                    })}
                    {b.titulo && b.depois && (
                      <tr className="border-t border-slate-200">
                        <td colSpan={18} className="py-2.5 pl-4 pr-2 text-xs text-slate-500">
                          {b.titulo.split(" · ")[0]} continua na próxima página. O subtotal do dia aparece no fim dele.
                        </td>
                      </tr>
                    )}
                    {b.titulo && !b.depois && (
                      <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold text-slate-700">
                        <td className="py-2.5 pl-4 pr-2">
                          Subtotal · {b.t.n} {b.t.n === 1 ? "pedido" : "pedidos"}
                        </td>
                        <td className="px-2 py-2.5 text-center tabular-nums">{b.t.un}</td>
                        <td colSpan={4} />
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.preco)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.preco - b.t.comissao - b.t.frete)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.comissao - b.t.afiliado)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{b.t.afiliado > 0 ? num(b.t.afiliado) : "—"}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.frete)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">{num(b.t.freteComprador)}</td>
                        <td />
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.impostos)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{num(b.t.custo)}</td>
                        <td className={`px-2 py-2.5 text-right tabular-nums ${cor(b.t.sobra)}`}>{num(b.t.sobra)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{b.t.preco > 0 ? pct((b.t.sobra / b.t.preco) * 100) : "—"}</td>
                        <td className="py-2.5 pl-2 pr-4 text-right tabular-nums">{b.t.custo > 0 ? pct((b.t.sobra / b.t.custo) * 100) : "—"}</td>
                      </tr>
                    )}
                  </tbody>
                ))}
                <tfoot>
                  <tr className="font-semibold text-slate-900">
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white py-3 pl-4 pr-2 shadow-[0_-1px_0_#e2e8f0]">
                      Total do período · {grupos.length} {grupos.length === 1 ? "pedido" : "pedidos"}
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-center tabular-nums shadow-[0_-1px_0_#e2e8f0]" title="Unidades vendidas no período">
                      {totalUnidades}
                    </td>
                    <td colSpan={4} className="sticky bottom-0 border-t border-slate-300 bg-white shadow-[0_-1px_0_#e2e8f0]" />
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">
                      <Tip titulo="Venda total" nota="Soma das vendas listadas.">{num(totalPreco)}</Tip>
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">
                      <Tip titulo="Repasse total" linhas={[["Venda", brl(totalPreco)], ["− Comissão", brl(totalTaxa)], ["− Frete", brl(totalFrete)], ["= Repasse", `${brl(totalPreco - totalTaxa - totalFrete)} · ${pCel(totalPreco - totalTaxa - totalFrete, totalPreco) ?? "—"}`]]}>
                        {num(totalPreco - totalTaxa - totalFrete)}
                      </Tip>
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">
                      <Tip titulo="Comissão total" linhas={[["Cobrado pelos marketplaces", brl(totalTaxa - totalAfiliado)], ["% do faturamento", pCel(totalTaxa - totalAfiliado, totalPreco) ?? "—"]]}>{num(totalTaxa - totalAfiliado)}</Tip>
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">{totalAfiliado > 0 ? num(totalAfiliado) : "—"}</td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">{num(totalFrete)}</td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums text-slate-500 shadow-[0_-1px_0_#e2e8f0]">{num(totalFreteComprador)}</td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white shadow-[0_-1px_0_#e2e8f0]" />
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">{num(totalImpostos)}</td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">{num(totalCusto)}</td>
                    <td className={`sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0] ${cor(totalSobra)}`}>
                      <Tip titulo="Sobrou total" linhas={[["Venda", brl(totalPreco)], ["− Comissão", brl(totalTaxa)], ["− Frete", brl(totalFrete)], ["− Impostos", brl(totalImpostos)], ["− Custo", brl(totalCusto)], ["= Sobrou", brl(totalSobra)]]}>
                        {num(totalSobra)}
                      </Tip>
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white px-2 py-3 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">
                      <Tip titulo="Margem de contribuição" linhas={[["Sobrou", brl(totalSobra)], ["÷ Venda", brl(totalPreco)]]}>{margemTotal != null ? pct(margemTotal) : "—"}</Tip>
                    </td>
                    <td className="sticky bottom-0 border-t border-slate-300 bg-white py-3 pl-2 pr-4 text-right tabular-nums shadow-[0_-1px_0_#e2e8f0]">
                      <Tip titulo="ROI" linhas={[["Sobrou", brl(totalSobra)], ["÷ Custo", brl(totalCusto)]]}>{roiTotal != null ? pct(roiTotal) : "—"}</Tip>
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
          {ordenados.length > OPCOES_POR_PAGINA[0] && (
            <Paginacao
              pagina={paginaAtual}
              total={totalPaginas}
              inicio={inicioPagina}
              naPagina={daPagina.length}
              pedidos={ordenados.length}
              porPagina={porPagina}
              onPagina={irParaPagina}
              onPorPagina={setPorPagina}
            />
          )}

          {gruposCancelados.length > 0 && (
            <section aria-labelledby="cancelados-titulo" className="card !p-0">
              <h2 id="cancelados-titulo">
                <button
                  type="button"
                  onClick={() => setVerCancelados((v) => !v)}
                  aria-expanded={verCancelados}
                  aria-controls="cancelados-corpo"
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-3xl px-4 py-3 text-left hover:bg-slate-50 sm:px-5"
                >
                  <span className="text-sm font-semibold text-slate-900">Cancelados no período</span>
                  <span className="flex items-center gap-3 text-sm text-slate-600">
                    <span className="tabular-nums">
                      {gruposCancelados.length} {gruposCancelados.length === 1 ? "pedido" : "pedidos"} · {brl(gruposCancelados.reduce((t, g) => t + g.preco, 0))} fora da conta
                    </span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${verCancelados ? "rotate-180" : ""}`}>
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </span>
                </button>
              </h2>
              {verCancelados && (
                <div id="cancelados-corpo" className="border-t border-slate-100">
                  <p className="px-4 pt-3 text-xs text-slate-500 sm:px-5">
                    Pedidos que o marketplace cancelou depois de virar venda. Eles saem do faturamento, do custo e do lucro em todas as telas.
                  </p>
                  <div className="overflow-auto px-2 pb-3 sm:px-3">
                    <table className="w-full min-w-[900px] text-[13px]">
                      <thead>
                        <tr className="text-left text-xs text-slate-500">
                          <th className="px-2 py-2 font-medium">Pedido</th>
                          <th className="px-2 py-2 font-medium">Vendido em</th>
                          <th className="px-2 py-2 font-medium">Cancelado em</th>
                          <th className="px-2 py-2 font-medium">Produto</th>
                          <th className="px-2 py-2 text-center font-medium">Qtd</th>
                          <th className="px-2 py-2 text-right font-medium">Valor</th>
                          <th className="px-2 py-2 text-right font-medium">Custo que saiu</th>
                          <th className="px-2 py-2 font-medium">Motivo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gruposCancelados.map((g) => (
                          <tr key={g.chave} className="border-t border-slate-100">
                            <td className="px-2 py-2.5">
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <MarcaMP mp={g.mp} tamanho={18} />
                                <span className="tabular-nums">{g.pedido}</span>
                                {nomeLoja(g.contaId) && <span className="text-slate-500">{nomeLoja(g.contaId)}</span>}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{dataHora(g.vendidoEm)}</td>
                            <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{dataHora(g.canceladoEm)}</td>
                            <td className="max-w-[260px] px-2 py-2.5">
                              <div className="truncate" title={g.produtos.join("\n")}>
                                {g.produtos.join(" + ")}
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-center tabular-nums">{g.qtd}</td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-slate-500 line-through">{brl(g.preco)}</td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">{g.custo > 0 ? brl(g.custo) : "—"}</td>
                            <td className="px-2 py-2.5 text-slate-600">{g.motivo}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
          <p className="text-xs text-slate-500">
            Repasse = venda – comissão – frete (o que o marketplace libera). Sobrou = venda − comissão − frete − impostos − custo. Margem de contribuição = sobrou ÷ venda. Retorno sobre o investimento (ROI) = sobrou ÷ custo do produto.
          </p>
        </>
      )}

      {pedidoAberto && (
        <PainelPedido
          key={pedidoAberto.pedido}
          pedido={pedidoAberto}
          loja={nomeLoja(pedidoAberto.contaId)}
          onFechar={() => {
            setAberto(null);
            setEditId(null);
            setRetornoCusto(null);
          }}
          retorno={retornoCusto}
          edicao={{ id: editId, valor: custoManual, senha, salvando }}
          onEditar={(i) => {
            setRetornoCusto(null);
            setEditId(i.id);
            setCustoManual(i.custo > 0 ? String(Math.round((i.custo / Math.max(1, i.qtd)) * 100) / 100).replace(".", ",") : "");
            setSenha("");
          }}
          onCancelar={() => setEditId(null)}
          onValor={setCustoManual}
          onSenha={setSenha}
          onSalvar={(i) => salvarCusto(i)}
          onNota={(r) => {
            const e = estadoDaResposta(r);
            if (e !== "erro") setNotasLidas((m) => ({ ...m, [pedidoAberto.pedido]: e }));
          }}
        />
      )}
    </div>
  );
}

type TipLinha = [string, string];

const OPCOES_POR_PAGINA = [50, 100, 200];

// Páginas 1 … 4 5 6 … 25: primeira, última e as vizinhas da atual
function paginasVisiveis(atual: number, total: number): (number | "…")[] {
  const lista = Array.from(new Set([1, total, atual - 1, atual, atual + 1]))
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const saida: (number | "…")[] = [];
  lista.forEach((p, i) => {
    if (i > 0 && p - lista[i - 1] > 1) saida.push("…");
    saida.push(p);
  });
  return saida;
}

function Paginacao({ pagina, total, inicio, naPagina, pedidos, porPagina, onPagina, onPorPagina }: { pagina: number; total: number; inicio: number; naPagina: number; pedidos: number; porPagina: number; onPagina: (n: number) => void; onPorPagina: (n: number) => void }) {
  const fmt = (n: number) => n.toLocaleString("pt-BR");
  return (
    <nav aria-label="Páginas dos pedidos" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-slate-600">
        Mostrando {fmt(inicio + 1)} a {fmt(inicio + naPagina)} de {fmt(pedidos)} pedidos
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="btn-ghost !px-3 !py-1.5" onClick={() => onPagina(pagina - 1)} disabled={pagina <= 1}>
          Anterior
        </button>
        {paginasVisiveis(pagina, total).map((p, i) =>
          p === "…" ? (
            <span key={`r${i}`} className="px-1 text-slate-400" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPagina(p)}
              aria-current={p === pagina ? "page" : undefined}
              aria-label={`Página ${p}`}
              className={`h-9 min-w-[36px] rounded-lg px-2 tabular-nums ${p === pagina ? "bg-brand font-semibold text-white" : "text-slate-700 hover:bg-slate-100"}`}
            >
              {p}
            </button>
          ),
        )}
        <button type="button" className="btn-ghost !px-3 !py-1.5" onClick={() => onPagina(pagina + 1)} disabled={pagina >= total}>
          Próxima
        </button>
      </div>
      <label className="flex items-center gap-2 text-slate-600">
        Por página
        <select className="input !w-auto !py-1.5" value={porPagina} onChange={(e) => onPorPagina(Number(e.target.value))}>
          {OPCOES_POR_PAGINA.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}

// Botão pequeno de copiar ao lado do número do pedido (não abre o painel do pedido)
function BotaoCopiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {
          /* sem permissão para copiar */
        }
      }}
      aria-label={ok ? "Número copiado" : rotulo}
      title={ok ? "Copiado" : "Copiar número"}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-slate-100 ${ok ? "text-emerald-700" : "text-slate-400 hover:text-slate-700"}`}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {ok ? <path d="M5 12.5 10 17 19 7" /> : <path d="M9 9h10v10H9zM5 15V5h10" />}
      </svg>
    </button>
  );
}
// Balãozinho que explica de onde veio o número (aparece ao passar o mouse).
// Nota fiscal na tabela (Mercado Livre e Shopee): ✓ verde quando foi lida, ponto âmbar quando o marketplace não tem a nota
function SinalNota({ estado, mp }: { estado: EstadoNota | null; mp: string }) {
  if (mp !== "mercado_livre" && mp !== "shopee")
    return (
      <span className="text-slate-300" title="A leitura da nota fiscal ainda não existe para este marketplace.">
        —
      </span>
    );
  if (estado === "lendo")
    return (
      <span className="text-xs text-slate-400" title="Lendo a nota fiscal">
        …
      </span>
    );
  if (estado && estado !== "erro" && estado.nf === "lida")
    return (
      <Tip titulo="Nota fiscal lida" linhas={[["Número", estado.numero || "—"], ["Total da nota", brl(estado.total)]]} nota="Abra o pedido para ver os valores da nota.">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="block text-emerald-600">
          <path d="M20 6 9 17l-5-5" />
        </svg>
        <span className="sr-only">Nota lida</span>
      </Tip>
    );
  if (estado && estado !== "erro")
    return (
      <Tip
        titulo="Nota fiscal não encontrada"
        nota={
          mp === "shopee"
            ? "A Shopee ainda não tem a nota deste pedido (ela é enviada para a Shopee antes do envio). Ela é procurada de novo depois de algumas horas."
            : "O Mercado Livre ainda não tem a nota deste pedido, nem pelo emissor dele nem anexada na venda. Ela é procurada de novo depois de algumas horas."
        }
      >
        <span className="block h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
        <span className="sr-only">Nota não encontrada</span>
      </Tip>
    );
  return (
    <span className="text-slate-300" title="Não deu para ler a nota agora. Abra o pedido para tentar de novo.">
      —
    </span>
  );
}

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

const pCel = (parte: number, base: number) => (base > 0 && parte > 0 ? `${((parte / base) * 100).toFixed(1).replace(".", ",")}%` : null);
const Pc = ({ v }: { v: string | null }) => (v ? <div className="font-mono text-[11px] text-slate-500">{v}</div> : null);

type Parte = { nome: string; valor: number; cor: string };

const pctTexto = (parte: number, base: number) => (base > 0 ? `${((parte / base) * 100).toFixed(1).replace(".", ",")}%` : "—");

// Números do período num bloco só: os 4 principais em cima e, embaixo, para onde foi cada real do faturamento
// (barra empilhada com legenda; as cores passaram no teste de daltonismo na ordem da barra).
function ResumoPeriodo({
  pedidos,
  faturamento,
  sobra,
  margem,
  roi,
  partes,
  freteComprador,
}: {
  pedidos: number;
  faturamento: number;
  sobra: number;
  margem: number | null;
  roi: number | null;
  partes: Parte[];
  freteComprador: number;
}) {
  const base = Math.max(faturamento, partes.reduce((t, p) => t + p.valor, 0));
  const visiveis = partes.filter((p) => p.valor > 0);
  const kpis: { rotulo: string; valor: string; chip: string; icone: string; valorCls?: string }[] = [
    { rotulo: "Pedidos", valor: String(pedidos), chip: "bg-sky-100 text-sky-700", icone: "M4 7h16l-1.5 12h-13zM9 7V5a3 3 0 0 1 6 0v2" },
    { rotulo: "Faturamento", valor: brl(faturamento), chip: "bg-indigo-100 text-indigo-700", icone: "M3 17l6-6 4 4 8-8M15 7h6v6" },
    {
      rotulo: sobra < 0 ? "Prejuízo" : "Sobrou",
      valor: brl(sobra),
      chip: sobra < 0 ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700",
      icone: "M12 3v18M17 7.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.6 5 3.2 5 1.3 5 3.3-2.2 3.5-5 3.5-5-1.4-5-3.3",
      valorCls: sobra < 0 ? "text-red-700" : "text-emerald-700",
    },
    {
      rotulo: "Margem / ROI",
      valor: `${margem != null ? pct(margem) : "—"} / ${roi != null ? pct(roi) : "—"}`,
      chip: "bg-amber-100 text-amber-700",
      icone: "M19 5 5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
    },
  ];
  return (
    <section className="card p-4" aria-label="Resumo do período">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.rotulo} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${k.chip}`} aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d={k.icone} />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500">{k.rotulo}</p>
              <p className={`truncate text-lg font-semibold leading-tight tabular-nums ${k.valorCls ?? "text-slate-900"}`}>{k.valor}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-xs font-medium text-slate-500">Onde o faturamento foi gasto</p>
          {freteComprador > 0 && (
            <p
              className="text-[11px] text-slate-500"
              title="O frete pago pelo comprador não fica com você; no Mercado Livre ele vai na nota fiscal e, nas vendas a partir de 1º/01/2027, entra na base do imposto"
            >
              Frete pago pelo comprador: {brl(freteComprador)} ({pctTexto(freteComprador, faturamento)}). No Mercado Livre, entra no imposto a partir de 1º/01/2027
            </p>
          )}
        </div>
        {base > 0 ? (
          <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-white" role="img" aria-label={visiveis.map((p) => `${p.nome} ${pctTexto(p.valor, base)}`).join(", ")}>
            {visiveis.map((p) => (
              <div key={p.nome} className="h-full" style={{ width: `${(p.valor / base) * 100}%`, background: p.cor }} title={`${p.nome}: ${brl(p.valor)} (${pctTexto(p.valor, faturamento)})`} />
            ))}
          </div>
        ) : (
          <div className="h-3 w-full rounded-full bg-slate-100" />
        )}
        <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {partes.map((p) => {
            const prejuizo = p.nome === "Sobrou" && sobra < 0;
            return (
              <li key={p.nome} className="flex min-w-0 items-start gap-2">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.cor }} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-[11px] text-slate-500">{prejuizo ? "Prejuízo" : p.nome}</p>
                  <p className={`text-sm font-semibold tabular-nums ${prejuizo ? "text-red-700" : "text-slate-900"}`}>
                    {brl(prejuizo ? sobra : p.valor)}{" "}
                    <span className="text-[11px] font-normal text-slate-500">{pctTexto(prejuizo ? sobra : p.valor, faturamento)}</span>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
