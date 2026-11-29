import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company, Listing, Product } from "@/lib/types";
import { calcularLucro, precoParaMargem, type EntradaPreco } from "@/lib/pricing";
import { entradaDoAnuncio } from "@/lib/anuncio";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";
import { IndiceSku } from "@/lib/sku";
import { supabaseAdmin } from "./supabase-admin";
import { ttsRequest } from "./tiktok";

// Promoções da TikTok Shop: lê as promoções da loja, os produtos (SKUs) e calcula a margem de cada SKU em um preço de promoção.
// Mesma regra do Mercado Livre: a margem mínima é a do SKU no armazém (“Margem mínima da promoção”) ou 10% quando o SKU não define.

export const MARKETPLACE_TT = "tiktok_shop";
export const MARGEM_MINIMA_PADRAO = 10;

const canalTT = CANAIS.find((c) => c.id === "tiktok_shop")!;
const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const centavos = (v: number) => Math.round(v * 100) / 100;
type Bruto = Record<string, unknown>;
export type Acesso = { token: string; cipher: string | null };

async function emLotes<T, R>(lista: T[], tamanho: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(...(await Promise.all(lista.slice(i, i + tamanho).map(f))));
  return out;
}

// ---------- Promoções (atividades) ----------

export type AtividadeTT = {
  id: string;
  titulo: string;
  tipo: string; // DIRECT_DISCOUNT | FIXED_PRICE | FLASHSALE
  status: string; // ONGOING | NOT_START | EXPIRED | DEACTIVATED ...
  nivel: string; // PRODUCT | VARIATION
  inicio: number; // segundos desde 1970
  fim: number;
  criada: number;
};

function paraAtividade(a: Bruto): AtividadeTT {
  return {
    id: String(a.id ?? a.activity_id ?? ""),
    titulo: String(a.title ?? ""),
    tipo: String(a.activity_type ?? ""),
    status: String(a.status ?? ""),
    nivel: String(a.product_level ?? ""),
    inicio: n(a.begin_time),
    fim: n(a.end_time),
    criada: n(a.create_time),
  };
}

// Promoções da loja (a TikTok entrega por páginas). Sem status traz todas; com status filtra no servidor da TikTok.
export async function atividadesTT(ac: Acesso, status?: string): Promise<{ lista: AtividadeTT[]; amostra: Bruto | null }> {
  const lista: AtividadeTT[] = [];
  let amostra: Bruto | null = null;
  let pageToken = "";
  for (let pg = 0; pg < 6; pg++) {
    // Nesta busca a TikTok quer page_size como número dentro do corpo (na URL ele chega como texto e é recusado)
    const d = await ttsRequest<{ activities?: Bruto[]; next_page_token?: string }>("POST", "/promotion/202309/activities/search", ac.token, {
      body: { page_size: 50, ...(pageToken ? { page_token: pageToken } : {}), ...(status ? { status } : {}) },
      shopCipher: ac.cipher,
    });
    for (const a of d.activities ?? []) {
      amostra = amostra ?? a;
      lista.push(paraAtividade(a));
    }
    pageToken = d.next_page_token ?? "";
    if (!pageToken) break;
  }
  return { lista, amostra };
}

export type ItemAtividadeTT = {
  id: string; // produto (promoção por produto) ou SKU (promoção por variação)
  produto_id: string;
  nivel: "produto" | "sku";
  preco: number | null; // preço na promoção (preço fixo / relâmpago)
  desconto: string | null; // % de desconto (desconto direto)
  limite: number | null; // unidades na promoção
  limite_por_cliente: number | null;
};
export type DetalheAtividadeTT = AtividadeTT & { itens: ItemAtividadeTT[]; amostra: Bruto | null };

function itemDe(x: Bruto, produtoId: string, nivel: "produto" | "sku"): ItemAtividadeTT {
  const preco = (x.activity_price ?? null) as Bruto | null;
  const lim = x.quantity_limit != null ? n(x.quantity_limit) : null;
  const porCliente = x.quantity_per_user != null ? n(x.quantity_per_user) : null;
  return {
    id: String(x.id ?? ""),
    produto_id: produtoId,
    nivel,
    preco: preco && preco.amount != null ? n(preco.amount) : null,
    desconto: x.discount != null && String(x.discount) !== "" ? String(x.discount) : null,
    limite: lim != null && lim >= 0 ? lim : null,
    limite_por_cliente: porCliente != null && porCliente >= 0 ? porCliente : null,
  };
}

export async function detalheAtividadeTT(ac: Acesso, id: string): Promise<DetalheAtividadeTT> {
  const d = await ttsRequest<Bruto>("GET", `/promotion/202309/activities/${encodeURIComponent(id)}`, ac.token, { shopCipher: ac.cipher });
  const base = paraAtividade({ ...d, id: d.id ?? d.activity_id ?? id });
  const itens: ItemAtividadeTT[] = [];
  for (const p of (d.products as Bruto[] | undefined) ?? []) {
    const pid = String(p.id ?? "");
    const skus = (p.skus as Bruto[] | undefined) ?? [];
    if (skus.length) skus.forEach((s) => itens.push(itemDe(s, pid, "sku")));
    else itens.push(itemDe(p, pid, "produto"));
  }
  return { ...base, itens, amostra: ((d.products as Bruto[] | undefined) ?? [])[0] ?? null };
}

// ---------- Produtos (SKUs) da loja ----------

export type SkuLoja = {
  produto_id: string;
  sku_id: string;
  titulo: string;
  variacao: string;
  seller_sku: string;
  preco: number;
  estoque: number;
};

const variacaoDe = (s: Bruto) =>
  ((s.sales_attributes as Bruto[] | undefined) ?? [])
    .map((a) => String(a.value_name ?? "").trim())
    .filter(Boolean)
    .join(" / ");
const precoDe = (s: Bruto) => {
  const p = (s.price ?? {}) as Bruto;
  return n(p.sale_price ?? p.tax_exclusive_price ?? p.amount);
};
const estoqueDe = (s: Bruto) => ((s.inventory as Bruto[] | undefined) ?? []).reduce((t, i) => t + n(i.quantity), 0);

function skusDoProduto(p: Bruto): SkuLoja[] {
  const pid = String(p.id ?? "");
  const titulo = String(p.title ?? "");
  return ((p.skus as Bruto[] | undefined) ?? []).map((s) => ({
    produto_id: pid,
    sku_id: String(s.id ?? ""),
    titulo,
    variacao: variacaoDe(s),
    seller_sku: String(s.seller_sku ?? "").trim(),
    preco: precoDe(s),
    estoque: estoqueDe(s),
  }));
}

// Uma página de produtos ativos. Se a busca não trouxer o preço de algum SKU, busca o detalhe daquele produto.
export async function produtosTT(ac: Acesso, pageToken: string, tamanho = 40): Promise<{ skus: SkuLoja[]; proximo: string; total: number; amostra: Bruto | null }> {
  const d = await ttsRequest<{ products?: Bruto[]; next_page_token?: string; total_count?: number }>("POST", "/product/202309/products/search", ac.token, {
    query: { page_size: tamanho, ...(pageToken ? { page_token: pageToken } : {}) },
    body: { status: "ACTIVATE" },
    shopCipher: ac.cipher,
  });
  const produtos = d.products ?? [];
  const semPreco = produtos.filter((p) => ((p.skus as Bruto[] | undefined) ?? []).some((s) => precoDe(s) <= 0));
  const detalhes = new Map<string, Bruto>();
  if (semPreco.length) {
    const lidos = await emLotes(semPreco, 4, (p) =>
      ttsRequest<Bruto>("GET", `/product/202309/products/${encodeURIComponent(String(p.id))}`, ac.token, { shopCipher: ac.cipher }).catch(() => null)
    );
    lidos.forEach((x) => x && detalhes.set(String(x.id ?? ""), x));
  }
  const skus = produtos.flatMap((p) => skusDoProduto(detalhes.get(String(p.id ?? "")) ?? p));
  return { skus, proximo: d.next_page_token ?? "", total: n(d.total_count), amostra: produtos[0] ?? null };
}

// ---------- Custo e margem ----------

export type Contexto = {
  empresas: Map<string, Company>;
  empresaPadrao: Company | null;
  empresaDaLoja: string | null;
  anuncios: Map<string, Listing>; // por SKU da TikTok (external_id)
  produtos: Map<string, Product>; // produtos do armazém por id
  porSku: IndiceSku<string>; // SKU do vendedor -> produto do armazém
};

// O índice de SKU do armazém é pesado de montar; fica guardado por 1 minuto para as páginas seguintes.
const cacheIndice = new Map<string, { em: number; indice: IndiceSku<string> }>();
async function indiceDeSku(admin: SupabaseClient, storeId: string): Promise<IndiceSku<string>> {
  const guardado = cacheIndice.get(storeId);
  if (guardado && Date.now() - guardado.em < 60_000) return guardado.indice;
  const indice = new IndiceSku<string>();
  for (let de = 0; ; de += 1000) {
    const { data } = await admin.from("products").select("id, sku, cost_price").eq("store_id", storeId).not("sku", "is", null).order("id").range(de, de + 999);
    (data ?? []).forEach((p) => indice.add(String(p.sku ?? ""), p.id as string, Number(p.cost_price) > 0 ? 1 : 0));
    if (!data || data.length < 1000) break;
  }
  cacheIndice.set(storeId, { em: Date.now(), indice });
  return indice;
}

export async function carregarContexto(storeId: string, shopId: string, skus: SkuLoja[]): Promise<Contexto> {
  const admin = supabaseAdmin();
  const empresas = new Map<string, Company>();
  let empresaPadrao: Company | null = null;
  const { data: emps } = await admin.from("companies").select("*").eq("store_id", storeId);
  for (const c of (emps ?? []) as Company[]) {
    empresas.set(c.id, c);
    if (c.is_default) empresaPadrao = c;
  }
  const { data: conn } = await admin.from("tiktok_connections").select("company_id").eq("store_id", storeId).eq("shop_id", shopId).maybeSingle();
  const empresaDaLoja = (conn?.company_id as string | null) ?? null;

  const anuncios = new Map<string, Listing>();
  const ids = Array.from(new Set(skus.map((s) => s.sku_id).filter(Boolean)));
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await admin.from("listings").select("*").eq("store_id", storeId).eq("marketplace_id", MARKETPLACE_TT).in("external_id", ids.slice(i, i + 150));
    ((data ?? []) as Listing[]).forEach((l) => anuncios.set(l.external_id, l));
  }

  const porSku = await indiceDeSku(admin, storeId);
  const prodIds = new Set<string>();
  for (const s of skus) {
    const pid = anuncios.get(s.sku_id)?.product_id ?? porSku.get(s.seller_sku);
    if (pid) prodIds.add(pid);
  }
  const produtos = new Map<string, Product>();
  const lista = Array.from(prodIds);
  for (let i = 0; i < lista.length; i += 150) {
    const { data } = await admin.from("products").select("*").in("id", lista.slice(i, i + 150));
    ((data ?? []) as Product[]).forEach((p) => produtos.set(p.id, p));
  }
  return { empresas, empresaPadrao, empresaDaLoja, anuncios, produtos, porSku };
}

// Taxas da TikTok Shop no preço (faixa de preço + 6% do frete grátis), sem mexer no custo, imposto nem frete.
function entradaNoPreco(base: EntradaPreco, preco: number): EntradaPreco {
  const f = faixaDoPreco(canalTT, preco);
  return { ...base, feePct: f.comissao + (canalTT.extraPct ?? 0), feeFixo: f.fixa === "metade" ? preco / 2 : f.fixa };
}

export const margemNoPreco = (base: EntradaPreco, preco: number): number => calcularLucro(preco, entradaNoPreco(base, preco)).margem;

// Menor preço que ainda entrega a margem desejada, conferindo faixa por faixa de taxa da TikTok.
export function precoMinimoParaMargem(base: EntradaPreco, margem: number): number | null {
  let inicio = 0;
  for (const f of canalTT.faixas) {
    const e: EntradaPreco = { ...base, feePct: f.comissao + (canalTT.extraPct ?? 0), feeFixo: f.fixa === "metade" ? 0 : f.fixa };
    const p = precoParaMargem(margem, e);
    if (p != null && p > inicio && p <= f.ate) return p;
    if (p != null && p <= inicio && inicio > 0) {
      const q = centavos(inicio + 0.01);
      if (calcularLucro(q, e).margem >= margem) return q;
    }
    inicio = f.ate;
  }
  return null;
}

export const margemMinimaDoSku = (p: Product | undefined): number =>
  p?.promo_min_margin != null && Number.isFinite(Number(p.promo_min_margin)) ? Number(p.promo_min_margin) : MARGEM_MINIMA_PADRAO;

export type AnaliseSku = SkuLoja & {
  armazem_id: string | null; // produto do armazém ligado ao SKU
  custo: number | null;
  margem: number | null; // % no preço de hoje
  minimo: number; // % de margem mínima do SKU
  preco_minimo: number | null; // menor preço que mantém a margem mínima
  desconto_max: number | null; // % de desconto máximo sobre o preço de hoje
  promo_auto: boolean;
};

// Entrada de cálculo do SKU (custo do armazém, créditos, imposto da empresa). null = sem custo cadastrado.
export function baseDoSku(s: SkuLoja, ctx: Contexto): { base: EntradaPreco | null; produto: Product | undefined } {
  const anuncio = ctx.anuncios.get(s.sku_id);
  const pid = anuncio?.product_id ?? ctx.porSku.get(s.seller_sku) ?? null;
  const produto = pid ? ctx.produtos.get(pid) : undefined;
  const empresa =
    (anuncio?.company_id ? ctx.empresas.get(anuncio.company_id) : undefined) ??
    (ctx.empresaDaLoja ? ctx.empresas.get(ctx.empresaDaLoja) : undefined) ??
    ctx.empresaPadrao ??
    null;
  const linha = anuncio ?? ({ units: 1, shipping_cost: 0 } as Listing);
  return { base: entradaDoAnuncio(linha, produto, empresa, 0, 0), produto };
}

export function analisarSku(s: SkuLoja, ctx: Contexto): AnaliseSku {
  const { base, produto } = baseDoSku(s, ctx);
  const minimo = margemMinimaDoSku(produto);
  const comum = { ...s, armazem_id: produto?.id ?? null, minimo, promo_auto: !!produto?.promo_auto };
  if (!base) return { ...comum, custo: null, margem: null, preco_minimo: null, desconto_max: null };
  const margem = s.preco > 0 ? margemNoPreco(base, s.preco) : null;
  const pm = precoMinimoParaMargem(base, minimo);
  const desc = pm != null && s.preco > 0 ? Math.max(0, (1 - pm / s.preco) * 100) : null;
  return { ...comum, custo: base.custo, margem, preco_minimo: pm, desconto_max: desc };
}
