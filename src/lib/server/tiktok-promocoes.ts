import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company, Listing, Product } from "@/lib/types";
import { calcularLucro, precoParaMargem, type EntradaPreco } from "@/lib/pricing";
import { entradaDoAnuncio } from "@/lib/anuncio";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";
import { IndiceSku } from "@/lib/sku";
import { supabaseAdmin } from "./supabase-admin";
import { tokenTikTok, ttsRequest } from "./tiktok";
import { detalhesPedidosTT, listarPedidosTT, registrosCom } from "./tiktok-pedidos";
import { valoresDeAds } from "@/lib/ads-extrato";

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
  origem: OrigemPromo;
  extra: Bruto; // campos da TikTok que a tela ainda não usa (ajudam a descobrir de onde a promoção veio)
};

// loja: preço base / desconto da loja · relampago: oferta relâmpago da loja · afiliado: oferta relâmpago ligada a um criador · live: oferta de LIVE
export type OrigemPromo = "loja" | "relampago" | "afiliado" | "live";

const CAMPOS_CONHECIDOS = new Set(["id", "activity_id", "title", "activity_type", "status", "product_level", "begin_time", "end_time", "create_time", "products"]);

// A TikTok não tem um campo próprio documentado para isso; olha os campos extras da promoção atrás de criador/afiliado/LIVE.
export function origemDe(tipo: string, extra: Bruto, titulo = ""): OrigemPromo {
  if (tipo !== "FLASHSALE") return "loja";
  const dica = JSON.stringify(extra).toLowerCase();
  if (/\blive\b|ao vivo/i.test(titulo)) return "live";
  if (/afiliad|criador|creator|affiliate/i.test(titulo)) return "afiliado";
  if (/creator|affiliate|collab|kol/.test(dica)) return "afiliado";
  if (/\blive\b|livestream|live_|_live/.test(dica)) return "live";
  return "relampago";
}

function paraAtividade(a: Bruto): AtividadeTT {
  const extra: Bruto = {};
  for (const [k, v] of Object.entries(a)) if (!CAMPOS_CONHECIDOS.has(k)) extra[k] = v;
  const tipo = String(a.activity_type ?? "");
  return {
    id: String(a.id ?? a.activity_id ?? ""),
    titulo: String(a.title ?? ""),
    tipo,
    status: String(a.status ?? ""),
    nivel: String(a.product_level ?? ""),
    inicio: n(a.begin_time),
    fim: n(a.end_time),
    criada: n(a.create_time),
    origem: origemDe(tipo, extra, String(a.title ?? "")),
    extra,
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

// Promoções que estão acontecendo ou programadas. Busca por status para não perdê-las no meio do histórico de encerradas.
export async function atividadesVivasTT(ac: Acesso): Promise<AtividadeTT[]> {
  try {
    const [a, b] = await Promise.all([atividadesTT(ac, "ONGOING"), atividadesTT(ac, "NOT_START")]);
    return [...a.lista, ...b.lista];
  } catch {
    return (await atividadesTT(ac)).lista;
  }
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
export type DetalheAtividadeTT = AtividadeTT & { itens: ItemAtividadeTT[]; amostra: Bruto | null; bruto: Bruto };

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
  const { products: _p, ...bruto } = d;
  void _p;
  return { ...base, itens, amostra: ((d.products as Bruto[] | undefined) ?? [])[0] ?? null, bruto };
}

export type ItemEnriquecidoTT = ItemAtividadeTT & {
  sku: string; // SKU do vendedor
  nome: string; // título do anúncio + variação
  imagem: string;
  custo: number | null;
  lucro: number | null; // R$ por unidade no preço da promoção
  margem: number | null; // % sobre o preço
  calculo: CalculoMargem | null;
};

// Cada item da oferta com SKU, nome, foto e a margem de lucro no preço da promoção (custo do armazém, taxas da TikTok e imposto da empresa)
export async function enriquecerItensTT(ac: Acesso, storeId: string, shopId: string, itens: ItemAtividadeTT[], afiliadoPct = 0, adsPct = 0): Promise<ItemEnriquecidoTT[]> {
  const produtoIds = Array.from(new Set(itens.map((i) => (i.nivel === "sku" ? i.produto_id : i.id)).filter(Boolean))).slice(0, 60);
  const { skus } = await skusDosProdutos(ac, produtoIds);
  const porId = new Map<string, SkuLoja>();
  skus.forEach((x) => {
    porId.set(x.sku_id, x);
    if (!porId.has(x.produto_id)) porId.set(x.produto_id, x);
  });
  const ctx = await carregarContexto(storeId, shopId, skus);
  return itens.map((i) => {
    const s = porId.get(i.id) ?? porId.get(i.produto_id);
    const nome = s ? [s.titulo, s.variacao].filter(Boolean).join(" · ") : "";
    const vazio = { sku: s?.seller_sku ?? "", nome, imagem: s?.imagem ?? "", custo: null, lucro: null, margem: null, calculo: null };
    if (!s || i.preco == null || i.preco <= 0) return { ...i, ...vazio };
    const { base } = baseDoSku(s, ctx);
    if (!base) return { ...i, ...vazio };
    const r = lucroNoPreco(base, i.preco, afiliadoPct, adsPct);
    return { ...i, ...vazio, custo: base.custo, lucro: r.lucro, margem: r.margem, calculo: r.calculo };
  });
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
  imagem?: string; // foto do SKU (ou a principal do produto)
};

const primeiraUrl = (v: unknown): string => {
  const o = (v ?? {}) as Bruto;
  const u = ((o.urls as string[] | undefined) ?? (o.thumb_urls as string[] | undefined) ?? [])[0];
  return typeof u === "string" ? u : "";
};
const imagemDe = (p: Bruto, s: Bruto): string => {
  for (const a of (s.sales_attributes as Bruto[] | undefined) ?? []) {
    const u = primeiraUrl(a.sku_img);
    if (u) return u;
  }
  return primeiraUrl(((p.main_images as Bruto[] | undefined) ?? [])[0]);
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
    imagem: imagemDe(p, s),
  }));
}

// Uma página de produtos ativos. Se a busca não trouxer o preço de algum SKU, busca o detalhe daquele produto.
export async function produtosTT(ac: Acesso, pageToken: string, tamanho = 40, simultaneas = 4): Promise<{ skus: SkuLoja[]; proximo: string; total: number; amostra: Bruto | null }> {
  const d = await ttsRequest<{ products?: Bruto[]; next_page_token?: string; total_count?: number }>("POST", "/product/202309/products/search", ac.token, {
    query: { page_size: tamanho, ...(pageToken ? { page_token: pageToken } : {}) },
    body: { status: "ACTIVATE" },
    shopCipher: ac.cipher,
  });
  const produtos = d.products ?? [];
  const semPreco = produtos.filter((p) => ((p.skus as Bruto[] | undefined) ?? []).some((s) => precoDe(s) <= 0));
  const detalhes = new Map<string, Bruto>();
  if (semPreco.length) {
    const lidos = await emLotes(semPreco, simultaneas, (p) =>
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

// Comissão do afiliado e gasto com anúncio (ROAS), em % do preço, vêm da configuração de margem de cada origem (Loja, Afiliado, LIVE)
export type CalculoMargem = {
  preco: number;
  custo: number;
  taxa_pct: number; // % da TikTok (faixa de preço + frete grátis)
  taxa_fixa: number; // R$ fixos da TikTok
  taxa_tiktok: number; // R$ total da TikTok
  afiliado_pct: number;
  afiliado: number; // R$ de comissão do afiliado
  ads_pct: number; // gasto com anúncio (ROAS) em % do preço
  ads: number;
  frete: number;
  impostos: number; // R$ (imposto sobre a venda, líquido de créditos e IR quando Lucro Real)
  regime: string;
  lucro: number;
  margem: number;
};
export function lucroNoPreco(base: EntradaPreco, preco: number, afiliadoPct = 0, adsPct = 0): { lucro: number; margem: number; calculo: CalculoMargem } {
  const e = entradaNoPreco(base, preco);
  const r = calcularLucro(preco, { ...e, feePct: e.feePct + afiliadoPct + adsPct });
  const afiliado = (preco * afiliadoPct) / 100;
  const ads = (preco * adsPct) / 100;
  const taxa_tiktok = r.taxaMarketplace - afiliado - ads;
  const emp = base.empresa;
  const regime = !emp ? "sem empresa (sem imposto)" : emp.regime === "simples" ? `Simples Nacional ${Number(emp.simples_aliquota) || 0}%` : "Lucro Real (ICMS/PIS/COFINS − créditos, mais IRPJ/CSLL)";
  return {
    lucro: r.lucro,
    margem: r.margem,
    calculo: { preco, custo: base.custo, taxa_pct: e.feePct, taxa_fixa: e.feeFixo, taxa_tiktok, afiliado_pct: afiliadoPct, afiliado, ads_pct: adsPct, ads, frete: base.frete, impostos: r.impostos, regime, lucro: r.lucro, margem: r.margem },
  };
}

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

// ---------- Planejar, criar e encerrar promoções ----------

export type TipoPromo = "DIRECT_DISCOUNT" | "FIXED_PRICE" | "FLASHSALE";
export const TIPOS_PROMO: TipoPromo[] = ["DIRECT_DISCOUNT", "FIXED_PRICE", "FLASHSALE"];
export const ehTipoPromo = (t: unknown): t is TipoPromo => TIPOS_PROMO.includes(t as TipoPromo);

// maximo: cada SKU recebe o maior desconto que mantém a margem mínima dele, até o teto. fixo: o mesmo desconto para todos (quem não aguenta fica de fora).
export type ModoDesconto = { modo: "maximo"; teto: number } | { modo: "fixo"; desconto: number };

export type ItemPlano = SkuLoja & {
  desconto: number | null; // % de desconto aplicado
  preco_promo: number | null;
  margem: number | null; // % de margem no preço da promoção
  minimo: number; // % de margem mínima do SKU
  ok: boolean; // entra na promoção
  motivo: string; // por que ficou de fora
  lim_origem?: number | null; // limite de unidades que o item tinha na promoção original
  cliente_origem?: number | null; // limite por cliente que o item tinha na promoção original
};

const arredonda = (v: number) => Math.round(v * 100) / 100;

export type Ocupados = { skus: Set<string>; produtos: Set<string> };

// Trava de margem: o SKU só entra se, no preço da promoção, a margem continuar na mínima dele. Sem custo cadastrado também fica de fora.
export function planejarItens(skus: SkuLoja[], ctx: Contexto, modo: ModoDesconto, tipo: TipoPromo, ocupados?: Ocupados): ItemPlano[] {
  return skus.map((s) => {
    const { base, produto } = baseDoSku(s, ctx);
    const minimo = margemMinimaDoSku(produto);
    const fora = (motivo: string): ItemPlano => ({ ...s, desconto: null, preco_promo: null, margem: null, minimo, ok: false, motivo });
    if (ocupados && (ocupados.skus.has(s.sku_id) || ocupados.produtos.has(s.produto_id))) return fora("já está em outra promoção neste período");
    if (!(s.preco > 0)) return fora("sem preço na TikTok");
    if (tipo === "FLASHSALE" && !(s.estoque > 0)) return fora("sem estoque para a oferta relâmpago");
    if (!base) return fora("sem custo no armazém: cadastre o custo do produto para a margem ser conferida");
    const precoCom = (d: number) => arredonda(s.preco * (1 - d / 100));
    // Vale também 1 centavo abaixo, caso a TikTok arredonde o preço da promoção para baixo
    const aguenta = (p: number) => margemNoPreco(base, p) >= minimo && margemNoPreco(base, Math.max(0.01, p - 0.01)) >= minimo;
    let d: number;
    if (modo.modo === "maximo") {
      const pm = precoMinimoParaMargem(base, minimo);
      if (pm == null) return fora("a margem mínima não é possível com as taxas da TikTok");
      d = Math.min(Math.floor(modo.teto), Math.floor((1 - pm / s.preco) * 100));
      // Depois de arredondar o preço para centavos a margem ainda precisa ficar na mínima
      while (d >= 1 && !aguenta(precoCom(d))) d -= 1;
      if (d < 1) return fora(`sem folga: com o preço de hoje a margem já está perto da mínima (${minimo}%)`);
    } else {
      d = Math.round(modo.desconto);
      if (!(d > 0 && d < 100)) return fora("desconto inválido");
    }
    const preco_promo = precoCom(d);
    const margem = margemNoPreco(base, preco_promo);
    if (!aguenta(preco_promo)) return fora(`com ${d}% de desconto a margem fica em ${margem.toFixed(1).replace(".", ",")}%, abaixo da mínima (${minimo}%)`);
    return { ...s, desconto: d, preco_promo, margem, minimo, ok: true, motivo: "" };
  });
}

// Lê de novo, na TikTok, os produtos escolhidos na tela (preço e estoque de agora, não os de quando a lista foi aberta)
export async function skusDosProdutos(ac: Acesso, produtoIds: string[], escolhidos?: Set<string>): Promise<{ skus: SkuLoja[]; erros: string[] }> {
  const erros: string[] = [];
  const lidos = await emLotes(produtoIds, 4, async (id) => {
    try {
      const d = await ttsRequest<Bruto>("GET", `/product/202309/products/${encodeURIComponent(id)}`, ac.token, { shopCipher: ac.cipher });
      if (d.status && !/^ACTIVATE/i.test(String(d.status))) {
        erros.push(`Produto ${id}: não está ativo na loja`);
        return [] as SkuLoja[];
      }
      return skusDoProduto({ ...d, id: d.id ?? id });
    } catch (e) {
      erros.push(`Produto ${id}: ${textoErro(e)}`);
      return [] as SkuLoja[];
    }
  });
  const todos = lidos.flat();
  return { skus: escolhidos ? todos.filter((x) => escolhidos.has(x.sku_id)) : todos, erros };
}

// SKUs que já estão em promoção que se sobrepõe ao período (a TikTok só aceita o produto em uma promoção por vez).
// Se não conseguir ler, devolve vazio e deixa a própria TikTok recusar.
// Oferta relâmpago convive com o preço base da loja (preço fixo / desconto de produto); o conflito é só entre promoções da mesma família.
const familiaDe = (tipo: string) => (tipo === "FLASHSALE" ? "flash" : "base");

export async function ocupadosNoPeriodo(ac: Acesso, atividades: AtividadeTT[], inicio: number, fim: number, tipo?: string): Promise<Ocupados> {
  const o: Ocupados = { skus: new Set(), produtos: new Set() };
  const agora = Math.floor(Date.now() / 1000);
  const vivas = atividades
    .filter((a) => !tipo || familiaDe(a.tipo) === familiaDe(tipo))
    .filter((a) => a.id && !/^(EXPIRED|DEACTIVATED|DRAFT|ENDED|CANCELL?ED|CLOSED)/i.test(a.status) && a.fim > agora && a.inicio < fim && a.fim > inicio)
    .slice(0, 12);
  await emLotes(vivas, 4, async (a) => {
    try {
      const d = await detalheAtividadeTT(ac, a.id);
      for (const i of d.itens) {
        if (i.nivel === "sku") o.skus.add(i.id);
        else o.produtos.add(i.id || i.produto_id);
      }
    } catch {
      /* segue sem este filtro */
    }
  });
  return o;
}

type ProdutoPromo = { id: string; quantity_limit?: number; quantity_per_user?: number; skus: Record<string, unknown>[] };

// Unidades do SKU na oferta relâmpago: espelha a oferta original (sem limite = -1; com limite, nunca acima do estoque)
function limiteSku(tipo: TipoPromo, i: ItemPlano): number {
  if (tipo !== "FLASHSALE") return -1;
  if (i.lim_origem != null && i.lim_origem > 0) return Math.min(i.lim_origem, Math.max(1, Math.floor(i.estoque)));
  return -1;
}

// Uma promoção por variação (SKU): cada SKU leva o próprio desconto ou preço
function corpoProdutos(tipo: TipoPromo, itens: ItemPlano[]): ProdutoPromo[] {
  const porProduto = new Map<string, ItemPlano[]>();
  for (const i of itens) porProduto.set(i.produto_id, [...(porProduto.get(i.produto_id) ?? []), i]);
  return Array.from(porProduto.entries()).map(([id, lista]) => ({
    id,
    // Oferta relâmpago: a TikTok exige o limite também no nível do produto (soma do estoque das variações)
    ...(tipo === "FLASHSALE" ? { quantity_limit: lista.some((i) => limiteSku(tipo, i) < 0) ? -1 : lista.reduce((t, i) => t + limiteSku(tipo, i), 0), quantity_per_user: -1 } : {}),
    skus: lista.map((i) => ({
      id: i.sku_id,
      quantity_limit: limiteSku(tipo, i),
      quantity_per_user: i.cliente_origem != null && i.cliente_origem > 0 ? i.cliente_origem : -1,
      ...(tipo === "DIRECT_DISCOUNT" ? { discount: String(i.desconto) } : { activity_price_amount: (i.preco_promo ?? 0).toFixed(2) }),
    })),
  }));
}

const textoErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Envia um lote. Se a TikTok recusar, divide ao meio para achar o produto que travou (limite de tentativas por promoção).
async function enviarLote(ac: Acesso, atividadeId: string, lote: ProdutoPromo[], erros: string[], orcamento: { n: number }, recusados: string[] = []): Promise<number> {
  const skus = lote.reduce((t, p) => t + p.skus.length, 0);
  orcamento.n -= 1;
  try {
    await ttsRequest<Bruto>("PUT", `/promotion/202309/activities/${encodeURIComponent(atividadeId)}/products`, ac.token, { body: { activity_id: atividadeId, products: lote }, shopCipher: ac.cipher });
    return skus;
  } catch (e) {
    const msg = textoErro(e);
    // 17029034: preço relâmpago precisa ser menor que o menor preço dos últimos 30 dias. A TikTok lista os SKUs que não passam: tira só eles e reenvia o resto
    if (/\[17029034\]/.test(msg)) {
      const ids = new Set((msg.match(/`([0-9,]+)`/g) ?? []).flatMap((t) => t.replace(/`/g, "").split(",")).filter(Boolean));
      if (ids.size) {
        const restante = lote
          .map((p) => ({ ...p, skus: p.skus.filter((sk) => !ids.has(String(sk.id))) }))
          .filter((p) => p.skus.length);
        const tirados = skus - restante.reduce((t, p) => t + p.skus.length, 0);
        if (tirados > 0) {
          erros.push(`${tirados} ${tirados === 1 ? "SKU ficou" : "SKUs ficaram"} de fora: o preço relâmpago não é menor que o menor preço dos últimos 30 dias (${Array.from(ids).slice(0, 6).join(", ")}${ids.size > 6 ? "…" : ""})`);
          ids.forEach((x) => recusados.push(x));
          return restante.length ? enviarLote(ac, atividadeId, restante, erros, orcamento, recusados) : 0;
        }
      }
    }
    if (lote.length === 1) {
      erros.push(`Produto ${lote[0].id}: ${msg}`);
      return 0;
    }
    if (orcamento.n <= 0 || /\[105005\]|does not include any scope/i.test(msg)) {
      erros.push(msg);
      return 0;
    }
    const meio = Math.ceil(lote.length / 2);
    const a = await enviarLote(ac, atividadeId, lote.slice(0, meio), erros, orcamento, recusados);
    const b = await enviarLote(ac, atividadeId, lote.slice(meio), erros, orcamento, recusados);
    return a + b;
  }
}

// Coloca os SKUs aprovados na promoção (até 300 SKUs por chamada, sem separar as variações de um mesmo produto)
export async function adicionarItensTT(ac: Acesso, atividadeId: string, tipo: TipoPromo, itens: ItemPlano[]): Promise<{ enviados: number; erros: string[]; recusados: string[] }> {
  const produtos = corpoProdutos(tipo, itens.filter((i) => i.ok));
  const lotes: ProdutoPromo[][] = [];
  let atual: ProdutoPromo[] = [];
  let n = 0;
  for (const p of produtos) {
    if (n + p.skus.length > 300 && atual.length) {
      lotes.push(atual);
      atual = [];
      n = 0;
    }
    atual.push(p);
    n += p.skus.length;
  }
  if (atual.length) lotes.push(atual);
  const erros: string[] = [];
  const orcamento = { n: 30 };
  let enviados = 0;
  const recusados: string[] = [];
  for (const lote of lotes) enviados += await enviarLote(ac, atividadeId, lote, erros, orcamento, recusados);
  return { enviados, erros, recusados };
}

export async function encerrarPromocaoTT(ac: Acesso, id: string): Promise<void> {
  await ttsRequest<Bruto>("POST", `/promotion/202309/activities/${encodeURIComponent(id)}/deactivate`, ac.token, { body: {}, shopCipher: ac.cipher });
}

// Cria a promoção (por variação) e coloca os SKUs aprovados. Promoção que ficou sem nenhum produto é encerrada.
export async function criarPromocaoTT(
  ac: Acesso,
  o: { titulo: string; tipo: TipoPromo; inicio: number; fim: number; estrito?: boolean; exato?: boolean },
  itens: ItemPlano[]
): Promise<{ activity_id: string; enviados: number; erros: string[]; recusados: string[]; fim_real: number }> {
  // Nome repetido (17029004): promoções encerradas também seguem ocupando o nome. Na colisão, acrescenta um código curto aleatório
  // e corta o começo do título (a data da edição, no fim, é preservada). Limite da TikTok: 50 caracteres.
  const comCodigo = (t: string, cod: string) => {
    const sufixo = cod ? ` ${cod}` : "";
    if (t.length + sufixo.length <= 50) return `${t}${sufixo}`;
    const i = t.lastIndexOf(" · ");
    const fim = i >= 0 ? t.slice(i) : "";
    const raiz = (i >= 0 ? t.slice(0, i) : t).slice(0, Math.max(5, 50 - fim.length - sufixo.length));
    return `${raiz}${fim}${sufixo}`.slice(0, 50);
  };
  let d: Bruto = {};
  // Duração: tenta a pedida; se a TikTok recusar o período (17029001), tenta durações menores e devolve a que valeu
  const total = o.fim - o.inicio;
  const duracoes = [total, ...[10 * 86400, 7 * 86400, 5 * 86400, 3 * 86400 - 600, 2 * 86400, 86400].filter((x) => x < total)];
  let fimReal = o.fim;
  let di = 0;
  for (let n = 1; ; n++) {
    const titulo = comCodigo(o.titulo, n === 1 ? "" : Math.random().toString(36).slice(2, 5));
    fimReal = o.inicio + duracoes[di];
    try {
      d = await ttsRequest<Bruto>("POST", "/promotion/202309/activities", ac.token, {
        body: { title: titulo, activity_type: o.tipo, begin_time: o.inicio, end_time: fimReal, product_level: "VARIATION" },
        shopCipher: ac.cipher,
      });
      break;
    } catch (e) {
      const m = String((e as Error).message);
      if (m.includes("17029001") && o.exato) throw new Error(`A TikTok recusou o período pedido (${Math.round(total / 86400)} dias, ${tituloBrasilia(o.inicio)} até ${tituloBrasilia(o.fim)}). Nada foi criado. Resposta da TikTok: ${m}`);
      if (m.includes("17029001") && di < duracoes.length - 1) {
        di++;
        n--; // mesmo nome, outra duração
        continue;
      }
      if (n >= 8 || !m.includes("17029004")) throw e;
    }
  }
  const id = String(d.activity_id ?? d.id ?? "");
  if (!id) throw new Error("A TikTok não devolveu o número da promoção criada.");
  const r = await adicionarItensTT(ac, id, o.tipo, itens);
  // Modo estrito: se a TikTok recusou algum SKU, a edição não fica pela metade — é desfeita e o usuário decide
  if (o.estrito && r.recusados.length) {
    await encerrarPromocaoTT(ac, id).catch(() => undefined);
    return { activity_id: id, enviados: 0, erros: r.erros, recusados: r.recusados, fim_real: fimReal };
  }
  if (r.enviados === 0) await encerrarPromocaoTT(ac, id).catch(() => undefined);
  else {
    // Confere na TikTok: se ela registrou menos SKUs do que foram enviados, avisa
    try {
      const d = await detalheAtividadeTT(ac, id);
      if (d.itens.length > 0 && d.itens.length < r.enviados) r.erros.push(`A TikTok registrou ${d.itens.length} SKUs na promoção, mas foram enviados ${r.enviados}. Confira em Ver produtos.`);
    } catch {
      /* conferência é só um extra */
    }
  }
  return { activity_id: id, ...r, fim_real: fimReal };
}


// ---------- Duplicar promoção (com trava de margem) ----------

const DIGITOS_DATA = / · \d\d-\d\d \d\dh\d\d$/;

// Refaz a promoção no próximo período. Cada SKU mantém o preço (ou o desconto) da original, mas só entra se a margem mínima ainda valer.
export type CopiaPromo = {
  origem: { id: string; titulo: string; tipo: string; status: string; inicio: number; fim: number };
  titulo: string;
  plano: ItemPlano[];
  entram: number;
  fora: number;
  inicio: number;
  fim: number;
  erros: string[];
  aviso: string;
  criada?: { id: string; itens: number; erros: string[]; recusados?: string[] };
};

// Menor preço por unidade em que cada SKU vendeu nos últimos 30 dias (pedidos importados, já com o desconto do vendedor).
// A TikTok só aceita oferta relâmpago com preço menor que o menor dos últimos 30 dias.
export async function menorPreco30TT(storeId: string, skuIds: string[]): Promise<Map<string, number>> {
  const admin = supabaseAdmin();
  const menor = new Map<string, number>();
  const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
  const porListing = new Map<string, string>();
  for (let i = 0; i < skuIds.length; i += 100) {
    const { data } = await admin.from("listings").select("id, external_id").eq("store_id", storeId).eq("marketplace_id", MARKETPLACE_TT).in("external_id", skuIds.slice(i, i + 100));
    (data ?? []).forEach((l) => porListing.set(l.id as string, l.external_id as string));
  }
  const listings = Array.from(porListing.keys());
  for (let i = 0; i < listings.length; i += 100) {
    for (let de = 0; de < 20000; de += 1000) {
      const { data } = await admin.from("sales").select("listing_id, sale_price, quantity").in("listing_id", listings.slice(i, i + 100)).gte("sold_at", desde).order("id").range(de, de + 999);
      for (const v of (data ?? []) as { listing_id: string; sale_price: number; quantity: number }[]) {
        const unit = Number(v.sale_price) / Math.max(Number(v.quantity) || 1, 1);
        const sku = porListing.get(v.listing_id);
        if (!sku || !(unit > 0)) continue;
        const m = menor.get(sku);
        if (m === undefined || unit < m) menor.set(sku, unit);
      }
      if (!data || data.length < 1000) break;
    }
  }
  return menor;
}

export async function duplicarPromocaoTT(
  ac: Acesso,
  storeId: string,
  shopId: string,
  atividadeId: string,
  o: { inicio?: number; criar: boolean; dias?: number; ajustar?: string[]; estrito?: boolean; cobrirSeg?: number; fimAlvo?: number; exato?: boolean }
): Promise<CopiaPromo> {
  const d = await detalheAtividadeTT(ac, atividadeId);
  if (!ehTipoPromo(d.tipo)) throw new Error(`Este tipo de promoção (${d.tipo || "desconhecido"}) ainda não dá para duplicar por aqui.`);
  const tipo: TipoPromo = d.tipo;
  if (!d.itens.length) throw new Error("A promoção original não tem produtos para duplicar.");

  const produtoIds = Array.from(new Set(d.itens.map((i) => (i.nivel === "sku" ? i.produto_id : i.id))));
  if (produtoIds.length > 150) throw new Error(`A promoção tem ${produtoIds.length} produtos: grande demais para duplicar de uma vez.`);
  const todosSku = d.itens.every((i) => i.nivel === "sku");
  const lidos = await skusDosProdutos(ac, produtoIds, todosSku ? new Set(d.itens.map((i) => i.id)) : undefined);
  if (!lidos.skus.length) throw new Error(lidos.erros[0] ?? "Nenhum produto da promoção original foi encontrado na TikTok.");
  const ctx = await carregarContexto(storeId, shopId, lidos.skus);

  const porSku = new Map(d.itens.filter((i) => i.nivel === "sku").map((i) => [i.id, i]));
  const porProduto = new Map(d.itens.filter((i) => i.nivel === "produto").map((i) => [i.id, i]));

  const agora = Math.floor(Date.now() / 1000);
  // Duplicar = mesmos valores praticados. Duração: a pedida (1 a 14 dias, termina 1 min antes da mesma hora do último dia, como no Seller Center)
  // ou a da promoção original (até 14 dias).
  const LIMITE_DIAS = 14 * 24 * 3600;
  const dias = o.dias && o.dias >= 1 ? Math.min(14, Math.floor(o.dias)) : 0;
  const duracaoPadrao = dias ? dias * 24 * 3600 - 60 : Math.min(LIMITE_DIAS, Math.max(900, d.fim - d.inicio));
  const aindaVale = d.fim > agora && !/^(EXPIRED|DEACTIVATED)/i.test(d.status);
  let inicio = o.inicio && o.inicio > 0 ? o.inicio : aindaVale ? d.fim + 60 : agora + 600;
  if (inicio < agora + 600) inicio = agora + 600;
  const duracao = o.fimAlvo && o.fimAlvo > inicio + 900 ? o.fimAlvo - inicio : o.cobrirSeg && o.cobrirSeg > 900 ? o.cobrirSeg : duracaoPadrao;
  const fim = inicio + duracao;

  let aviso = "";
  let ocupados: Ocupados | undefined;
  try {
    ocupados = await ocupadosNoPeriodo(ac, await atividadesVivasTT(ac), inicio, fim, tipo);
  } catch (e) {
    aviso = `Não deu para conferir se os produtos já estão em outra promoção (${textoErro(e)}). A TikTok vai recusar o que estiver.`;
  }

  // "*" = repetir R$ 0,01 abaixo do menor preço dos últimos 30 dias de cada SKU (e nunca acima do valor praticado na oferta original)
  const menor30 = o.ajustar?.includes("*") ? await menorPreco30TT(storeId, lidos.skus.map((x) => x.sku_id)).catch(() => new Map<string, number>()) : new Map<string, number>();

  const plano = lidos.skus.map((s): ItemPlano => {
    const { base, produto } = baseDoSku(s, ctx);
    const minimo = margemMinimaDoSku(produto);
    const fora = (motivo: string): ItemPlano => ({ ...s, desconto: null, preco_promo: null, margem: null, minimo, ok: false, motivo });
    const src = porSku.get(s.sku_id) ?? porProduto.get(s.produto_id);
    if (!src) return fora("não estava na promoção original");
    if (ocupados && (ocupados.skus.has(s.sku_id) || ocupados.produtos.has(s.produto_id))) return fora("já está em outra promoção neste período");
    if (!(s.preco > 0)) return fora("sem preço na TikTok");
    if (tipo === "FLASHSALE" && !(s.estoque > 0)) return fora("sem estoque para a oferta relâmpago");
    // Duplicar repete o valor já praticado: não recalcula margem nem exige custo (a margem só vale ao criar uma promoção nova)
    let precoPromo: number;
    if (tipo === "DIRECT_DISCOUNT") {
      const pc = Number(src.desconto);
      if (!(pc > 0 && pc < 100)) return fora("a promoção original não tinha desconto legível");
      precoPromo = arredonda(s.preco * (1 - pc / 100));
    } else {
      if (src.preco == null || !(src.preco > 0)) return fora("a promoção original não tinha preço legível");
      precoPromo = arredonda(src.preco);
      // Combinado com o usuário: R$ 0,01 a menos nos SKUs que a TikTok recusou por não serem menores que o menor preço de 30 dias
      if (o.ajustar?.includes("*")) {
        const m30 = menor30.get(s.sku_id);
        precoPromo = arredonda(Math.min(precoPromo, m30 ?? precoPromo) - 0.01);
      } else if (o.ajustar?.includes(s.sku_id)) precoPromo = arredonda(precoPromo - 0.01);
    }
    const margem = base ? margemNoPreco(base, precoPromo) : null;
    const desconto = s.preco > 0 ? Math.round((1 - precoPromo / s.preco) * 1000) / 10 : 0;
    return { ...s, desconto: tipo === "DIRECT_DISCOUNT" ? Math.round(Number(src.desconto)) : desconto, preco_promo: precoPromo, margem, minimo, ok: true, motivo: "", lim_origem: src.limite, cliente_origem: src.limite_por_cliente };
  });
  const entram = plano.filter((i) => i.ok).length;

  const sufixo = ` · ${tituloBrasilia(inicio)}`;
  const raiz = d.titulo.replace(DIGITOS_DATA, "").trim() || "Promoção";
  const titulo = `${raiz.slice(0, 50 - sufixo.length)}${sufixo}`;

  const base: CopiaPromo = {
    origem: { id: d.id, titulo: d.titulo, tipo: d.tipo, status: d.status, inicio: d.inicio, fim: d.fim },
    titulo,
    plano,
    entram,
    fora: plano.length - entram,
    inicio,
    fim,
    erros: lidos.erros,
    aviso,
  };
  if (!o.criar) return base;
  if (!entram) throw new Error("Nenhum produto passou na margem mínima (ou todos já estão em outra promoção): nada foi criado.");
  const c = await criarPromocaoTT(ac, { titulo, tipo, inicio, fim, estrito: o.estrito, exato: o.exato }, plano);
  return { ...base, fim: c.fim_real, criada: { id: c.activity_id, itens: c.enviados, erros: c.erros, recusados: c.recusados } };
}

// Repetir: agenda de uma vez as próximas edições, uma logo depois da outra (a próxima começa quando a anterior termina).
// A TikTok guarda as promoções agendadas, então não precisa de robô rodando: o preço troca sozinho na hora marcada.
export type RepeticaoPromo = { criadas: { id: string; titulo: string; inicio: number; fim: number; itens: number; erros?: string[] }[]; parou: string; ajuste?: { skus: string[]; inicio: number; alvoFim?: number; restantes: number; dias?: number } };
// cobrirDias: período total a cobrir (a TikTok pode aceitar menos que isso numa edição só; o app emenda as edições, cada uma 1 min depois da anterior).
export async function repetirPromocaoTT(
  ac: Acesso,
  storeId: string,
  shopId: string,
  atividadeId: string,
  vezes: number,
  dias?: number,
  ajustar: string[] = [],
  inicioInicial?: number,
  alvoFimInicial?: number,
  cobrirDias?: number,
  exato?: boolean
): Promise<RepeticaoPromo> {
  const criadas: RepeticaoPromo["criadas"] = [];
  let inicio: number | undefined = inicioInicial;
  let alvoFim = alvoFimInicial;
  const totalDias = cobrirDias && cobrirDias >= 1 ? Math.min(98, Math.floor(cobrirDias)) : 0;
  const totalSeg = totalDias ? totalDias * 86400 - 60 : 0;
  const cobrindo = !!(alvoFim || totalSeg);
  const maximo = cobrindo ? 12 : Math.min(7, Math.max(1, vezes));
  for (let i = 0; i < maximo; i++) {
    try {
      const c = await duplicarPromocaoTT(ac, storeId, shopId, atividadeId, { inicio, criar: true, dias: cobrindo ? undefined : dias, ajustar, estrito: true, exato, fimAlvo: alvoFim, cobrirSeg: !alvoFim && totalSeg ? totalSeg : undefined });
      if (!c.criada) return { criadas, parou: "A TikTok não confirmou a criação." };
      if (!alvoFim && totalSeg) alvoFim = c.inicio + totalSeg;
      if (c.criada.recusados?.length && ajustar.includes("*")) {
        return { criadas, parou: `Edição de ${tituloBrasilia(c.inicio)} não criada: mesmo com R$ 0,01 a menos, a TikTok recusou ${c.criada.recusados.length} SKUs (o menor preço dos últimos 30 dias deles é ainda mais baixo). SKUs: ${c.criada.recusados.slice(0, 8).join(", ")}${c.criada.recusados.length > 8 ? "…" : ""}` };
      }
      if (c.criada.recusados?.length) {
        const skus = Array.from(new Set([...ajustar, ...c.criada.recusados]));
        return { criadas, parou: `Edição de ${tituloBrasilia(c.inicio)} não criada: a TikTok recusou ${c.criada.recusados.length} SKUs porque o preço não é menor que o menor dos últimos 30 dias.`, ajuste: { skus, inicio: c.inicio, alvoFim, restantes: maximo - i, dias } };
      }
      // Sem nenhum produto aceito a promoção é desfeita (encerrada) logo após criar: não conta como criada
      if (!c.criada.itens) return { criadas, parou: `A TikTok não aceitou nenhum produto na edição de ${tituloBrasilia(c.inicio)}: ${c.criada.erros.slice(0, 3).join("; ") || "sem motivo informado"}` };
      criadas.push({ id: c.criada.id, titulo: c.titulo, inicio: c.inicio, fim: c.fim, itens: c.criada.itens, ...(c.criada.erros.length ? { erros: c.criada.erros.slice(0, 3) } : {}) });
      inicio = c.fim + 60;
      if (cobrindo && alvoFim && c.fim >= alvoFim - 3600) break;
    } catch (e) {
      return { criadas, parou: textoErro(e) };
    }
  }
  if (cobrindo && alvoFim && criadas.length && criadas[criadas.length - 1].fim < alvoFim - 3600) return { criadas, parou: "O período pedido não foi coberto por inteiro (limite de edições da rodada)." };
  return { criadas, parou: "" };
}

// ---------- Afiliados (colaboração com criadores) ----------

// A oferta relâmpago do criador nasce numa colaboração direcionada (Affiliate Seller API). Ainda não sabemos o formato exato da resposta
// nem se o app tem a permissão; esta leitura só consulta e devolve o que a TikTok responder (ou o motivo da recusa).
export type SondaAfiliados = { ok: boolean; versao: string | null; resposta: unknown; tentativas: Record<string, string>; pedidos?: { ok: boolean; resposta?: unknown; erro?: string }; pedidosLoja?: { ok: boolean; total?: number; chaves?: string[]; sinais?: { caminho: string; exemplo: string; pedidos: number }[]; erro?: string }; financeiro?: { ok: boolean; sinais?: { caminho: string; exemplo: string }[]; erro?: string } };

// Pedidos de afiliado (venda por criador): só consulta, para ver se a TikTok devolve o criador e o tipo (vídeo, LIVE, vitrine).
async function sondaPedidosAfiliado(ac: Acesso): Promise<NonNullable<SondaAfiliados["pedidos"]>> {
  try {
    const d = await ttsRequest<Bruto>("POST", "/affiliate_seller/202410/orders/search", ac.token, { query: { page_size: 20 }, body: { page_size: 20 }, shopCipher: ac.cipher });
    return { ok: true, resposta: d };
  } catch (e) {
    return { ok: false, erro: textoErro(e) };
  }
}

// Pedidos comuns da loja dos últimos 7 dias: procura campos que indiquem LIVE, criador, afiliado ou vídeo (sem copiar endereço nem dados do comprador).
async function sondaPedidosLoja(ac: Acesso): Promise<NonNullable<SondaAfiliados["pedidosLoja"]>> {
  try {
    const agora = Math.floor(Date.now() / 1000);
    const l = await listarPedidosTT(ac.token, ac.cipher, { de: agora - 7 * 86400, campo: "create_time", pageSize: 20 });
    const det = await detalhesPedidosTT(ac.token, ac.cipher, l.pedidos.map((p) => p.id).slice(0, 20));
    const chaves = new Set<string>();
    const sinais = new Map<string, { exemplo: string; pedidos: number }>();
    const RX = /live|creator|affiliate|content|trace|commission|video|source|channel|campaign|anchor|stream/i;
    const andar = (v: unknown, caminho: string, visto: Set<string>, prof: number) => {
      if (prof > 4 || v == null) return;
      if (Array.isArray(v)) return v.slice(0, 3).forEach((x) => andar(x, `${caminho}[]`, visto, prof + 1));
      if (typeof v !== "object") return;
      for (const [k, x] of Object.entries(v as Bruto)) {
        if (/address|buyer|email|phone|name$/i.test(k) && !RX.test(k)) continue;
        const c = caminho ? `${caminho}.${k}` : k;
        if (prof <= 1) chaves.add(c);
        if (RX.test(k)) {
          visto.add(c);
          const ex = typeof x === "object" ? JSON.stringify(x) : String(x);
          const atual = sinais.get(c);
          if (!atual) sinais.set(c, { exemplo: ex.slice(0, 120), pedidos: 0 });
        }
        andar(x, c, visto, prof + 1);
      }
    };
    for (const p of det) {
      const visto = new Set<string>();
      andar(p, "", visto, 0);
      visto.forEach((c) => {
        const x = sinais.get(c);
        if (x) x.pedidos += 1;
      });
    }
    return { ok: true, total: det.length, chaves: Array.from(chaves).sort(), sinais: Array.from(sinais, ([caminho, v]) => ({ caminho, ...v })) };
  } catch (e) {
    return { ok: false, erro: textoErro(e) };
  }
}

// Extrato financeiro (estimado e liquidado): procura a comissão do afiliado separada da comissão da plataforma.
async function sondaFinanceiro(ac: Acesso): Promise<NonNullable<SondaAfiliados["financeiro"]>> {
  const sinais = new Map<string, string>();
  const RX = /commission|affiliate|creator|partner|fee/i;
  const andar = (v: unknown, caminho: string, prof: number) => {
    if (prof > 6 || v == null) return;
    if (Array.isArray(v)) return v.slice(0, 2).forEach((x) => andar(x, `${caminho}[]`, prof + 1));
    if (typeof v !== "object") return;
    for (const [k, x] of Object.entries(v as Bruto)) {
      const c = caminho ? `${caminho}.${k}` : k;
      if (RX.test(k) && (typeof x !== "object" || x === null) && !sinais.has(c)) sinais.set(c, String(x).slice(0, 60));
      andar(x, c, prof + 1);
    }
  };
  const erros: string[] = [];
  const agora = Math.floor(Date.now() / 1000);
  try {
    const d = await ttsRequest<Bruto>("GET", "/finance/202507/orders/unsettled", ac.token, { query: { page_size: 10, sort_field: "order_create_time", sort_order: "ASC", search_time_ge: agora - 7 * 86400, search_time_lt: agora }, shopCipher: ac.cipher });
    andar({ estimado: d }, "", 0);
    // Todos os campos (só números/textos curtos, o extrato financeiro não traz dados do comprador) do pedido não liquidado mais recente:
    // mostra onde a TikTok põe a "Comissão paga aos criadores" que o Seller Center exibe.
    const regs = registrosCom(d, "est_settlement_amount");
    const reg = regs.find((r) => r.order_id) ?? null;
    if (reg) {
      const todas = (v: unknown, caminho: string, prof: number) => {
        if (prof > 7 || v == null) return;
        if (Array.isArray(v)) return v.slice(0, 2).forEach((x) => todas(x, `${caminho}[]`, prof + 1));
        if (typeof v !== "object") {
          if (sinais.size < 160) sinais.set(`[pedido ${String((reg as Bruto).order_id)}] ${caminho}`, String(v).slice(0, 40));
          return;
        }
        for (const [k, x] of Object.entries(v as Bruto)) todas(x, caminho ? `${caminho}.${k}` : k, prof + 1);
      };
      todas(reg, "", 0);
    }
  } catch (e) {
    erros.push(`estimado: ${textoErro(e)}`);
  }
  try {
    const l = await listarPedidosTT(ac.token, ac.cipher, { de: agora - 30 * 86400, campo: "create_time", pageSize: 20 });
    const entregue = l.pedidos.find((p) => /DELIVERED|COMPLETED/i.test(String(p.status ?? "")));
    if (entregue) andar({ liquidado: await ttsRequest<Bruto>("GET", `/finance/202501/orders/${encodeURIComponent(entregue.id)}/statement_transactions`, ac.token, { shopCipher: ac.cipher }) }, "", 0);
    else erros.push("liquidado: nenhum pedido entregue nos últimos 30 dias para ler");
  } catch (e) {
    erros.push(`liquidado: ${textoErro(e)}`);
  }
  if (!sinais.size && erros.length) return { ok: false, erro: erros.join(" | ") };
  return { ok: true, sinais: Array.from(sinais, ([caminho, exemplo]) => ({ caminho, exemplo })), ...(erros.length ? { erro: erros.join(" | ") } : {}) };
}

// ---------- Anúncios (ADS) no extrato ----------

// A API da loja não entrega campanhas nem gasto de anúncio (isso fica na API de Marketing da TikTok, com outra autorização). O que o extrato
// de cada pedido pode trazer são campos de ADS: tarifa do GMV Max e comissão de ADS paga ao criador. Esta leitura só consulta: conta, nos pedidos
// reais da conta, em quantos extratos cada campo de ADS veio e em quantos ele tem valor.
export type CampoAds = { campo: string; origem: "liquidado" | "a liquidar"; veio: number; comValor: number; soma: number };
export type SondaAds = { ok: boolean; liquidados: number; aLiquidar: number; campos: CampoAds[]; erro?: string };

export async function sondaAds(ac: Acesso): Promise<SondaAds> {
  const agora = Math.floor(Date.now() / 1000);
  const mapas: Record<CampoAds["origem"], Map<string, { veio: number; comValor: number; soma: number }>> = { liquidado: new Map(), "a liquidar": new Map() };
  const contar = (origem: CampoAds["origem"], valores: Map<string, number>) =>
    valores.forEach((valor, campo) => {
      const c = mapas[origem].get(campo) ?? { veio: 0, comValor: 0, soma: 0 };
      c.veio += 1;
      if (valor > 0) {
        c.comValor += 1;
        c.soma += valor;
      }
      mapas[origem].set(campo, c);
    });
  const erros: string[] = [];
  let liquidados = 0;
  let aLiquidar = 0;
  // Pedidos ainda não liquidados dos últimos 14 dias (valores estimados pela TikTok)
  try {
    const d = await ttsRequest<Bruto>("GET", "/finance/202507/orders/unsettled", ac.token, { query: { page_size: 50, sort_field: "order_create_time", sort_order: "ASC", search_time_ge: agora - 14 * 86400, search_time_lt: agora }, shopCipher: ac.cipher });
    for (const r of registrosCom(d, "est_settlement_amount")) {
      aLiquidar += 1;
      contar("a liquidar", valoresDeAds(r));
    }
  } catch (e) {
    erros.push(`a liquidar: ${textoErro(e)}`);
  }
  // Extrato final dos pedidos entregues mais recentes (entre 30 e 5 dias atrás, para já terem sido liquidados)
  try {
    const entregues: { id: string }[] = [];
    let pageToken = "";
    for (let pagina = 0; pagina < 4; pagina++) {
      const l = await listarPedidosTT(ac.token, ac.cipher, { de: agora - 30 * 86400, ate: agora - 5 * 86400, campo: "create_time", pageSize: 50, ...(pageToken ? { pageToken } : {}) });
      entregues.push(...l.pedidos.filter((p) => /DELIVERED|COMPLETED/i.test(String(p.status ?? ""))));
      pageToken = l.proximo;
      if (!pageToken) break;
    }
    const amostra = entregues.slice(-16);
    if (!amostra.length) erros.push("liquidado: nenhum pedido entregue entre 5 e 30 dias atrás para ler");
    await emLotes(amostra, 4, async (p) => {
      try {
        const d = await ttsRequest<Bruto>("GET", `/finance/202501/orders/${encodeURIComponent(p.id)}/statement_transactions`, ac.token, { shopCipher: ac.cipher });
        if (!registrosCom(d, "settlement_amount").length) return; // ainda sem extrato liquidado
        liquidados += 1;
        contar("liquidado", valoresDeAds(d));
      } catch {
        /* pedido sem extrato liquidado: segue para o próximo */
      }
    });
  } catch (e) {
    erros.push(`liquidado: ${textoErro(e)}`);
  }
  const campos: CampoAds[] = (["liquidado", "a liquidar"] as const).flatMap((origem) => Array.from(mapas[origem], ([campo, c]) => ({ campo, origem, veio: c.veio, comValor: c.comValor, soma: centavos(c.soma) })));
  const erro = erros.length ? erros.join(" | ") : undefined;
  if (!liquidados && !aLiquidar && erro) return { ok: false, liquidados, aLiquidar, campos, erro };
  return { ok: true, liquidados, aLiquidar, campos, ...(erro ? { erro } : {}) };
}

export async function sondaAfiliados(ac: Acesso): Promise<SondaAfiliados> {
  const [r, pedidos, pedidosLoja, financeiro] = await Promise.all([sondaColaboracoes(ac), sondaPedidosAfiliado(ac), sondaPedidosLoja(ac), sondaFinanceiro(ac)]);
  return { ...r, pedidos, pedidosLoja, financeiro };
}

async function sondaColaboracoes(ac: Acesso): Promise<SondaAfiliados> {
  const tentativas: Record<string, string> = {};
  for (const v of ["202508", "202412", "202405"]) {
    for (const variante of ["corpo", "url"] as const) {
      try {
        const d = await ttsRequest<Bruto>("POST", `/affiliate_seller/${v}/target_collaborations/search`, ac.token, {
          ...(variante === "corpo" ? { body: { page_size: 20 } } : { query: { page_size: 20 }, body: {} }),
          shopCipher: ac.cipher,
        });
        return { ok: true, versao: v, resposta: d, tentativas };
      } catch (e) {
        const m = textoErro(e);
        tentativas[`${v}/${variante}`] = m;
        if (/\[105005\]|does not include any scope/i.test(m)) return { ok: false, versao: null, resposta: null, tentativas };
      }
    }
  }
  return { ok: false, versao: null, resposta: null, tentativas };
}

// ---------- Promoção automática (robô) ----------

// Todos os SKUs ativos da loja (para por tempo ou quantidade, o que vier primeiro)
export async function catalogoTT(ac: Acesso, limiteMs = 35_000, maxSkus = 2000): Promise<{ skus: SkuLoja[]; completo: boolean }> {
  const t0 = Date.now();
  const skus: SkuLoja[] = [];
  let cursor = "";
  for (let pg = 0; pg < 80; pg++) {
    const p = await produtosTT(ac, cursor, 50, 10);
    skus.push(...p.skus);
    cursor = p.proximo;
    if (!cursor) return { skus, completo: true };
    if (skus.length >= maxSkus || Date.now() - t0 > limiteMs) break;
  }
  return { skus, completo: false };
}

export type RegraTT = {
  id: string;
  store_id: string;
  shop_id: string;
  nome: string;
  tipo: TipoPromo;
  desconto_teto: number;
  duracao_horas: number;
  so_promo_auto: boolean;
  ativo: boolean;
  total_criadas: number;
};

export type ResultadoRegra = {
  em: string;
  simulacao: boolean;
  criada: { id: string; titulo: string; inicio: number; fim: number; itens: number } | null;
  considerados: number; // SKUs que o robô olhou
  entram: number; // SKUs que passaram na trava de margem
  pulados: { nome: string; motivo: string }[];
  amostra: { nome: string; preco: number; preco_promo: number; desconto: number; margem: number }[];
  erros: string[];
  aviso: string;
};

const PREFIXO_ROBO = "Auto";
const promoAutoAtiva = (p: Product | undefined) => !!p?.promo_auto && p.promo_min_margin != null && Number.isFinite(Number(p.promo_min_margin));
const doisDig = (v: number) => String(v).padStart(2, "0");
// Data e hora de Brasília para o título da promoção (sem barras, para a TikTok não recusar o nome)
const tituloBrasilia = (seg: number) => {
  const d = new Date((seg - 3 * 3600) * 1000);
  return `${doisDig(d.getUTCDate())}-${doisDig(d.getUTCMonth() + 1)} ${doisDig(d.getUTCHours())}h${doisDig(d.getUTCMinutes())}`;
};
const emBrasilia = (seg: number) => {
  const d = new Date((seg - 3 * 3600) * 1000);
  const dois = (v: number) => String(v).padStart(2, "0");
  return `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)} ${dois(d.getUTCHours())}h${dois(d.getUTCMinutes())}`;
};

// Roda uma regra: lê os SKUs da loja, dá a cada um o maior desconto que mantém a margem mínima (até o teto) e cria a promoção.
// A promoção seguinte começa quando a anterior acaba, então a loja fica coberta sem criar duplicada.
export async function executarRegraTT(regra: RegraTT, o: { simular?: boolean; limiteMs?: number } = {}): Promise<ResultadoRegra> {
  const t0 = Date.now();
  const limite = o.limiteMs ?? 50_000;
  const r: ResultadoRegra = { em: new Date().toISOString(), simulacao: !!o.simular, criada: null, considerados: 0, entram: 0, pulados: [], amostra: [], erros: [], aviso: "" };
  try {
    const ac = await tokenTikTok(regra.store_id, regra.shop_id);
    if (!ac) throw new Error("Loja da TikTok Shop desconectada: conecte de novo em Integrações.");
    const agora = Math.floor(Date.now() / 1000);
    const nome = regra.nome.slice(0, 22);
    const marca = `${PREFIXO_ROBO} - ${nome} - `;

    // Já existe promoção desta regra cobrindo as próximas 24 horas? Então não cria outra.
    let fimCoberto = 0;
    const lista = await atividadesVivasTT(ac);
    for (const a of lista) {
      if (!a.titulo.startsWith(marca) || /^(EXPIRED|DEACTIVATED)/i.test(a.status) || a.fim <= agora) continue;
      fimCoberto = Math.max(fimCoberto, a.fim);
    }
    if (fimCoberto - agora > 24 * 3600 && !o.simular) {
      r.aviso = `Já existe promoção automática desta regra até ${emBrasilia(fimCoberto)}: nada a criar agora.`;
      return await guardar(regra, r);
    }
    const inicio = Math.max(agora + 600, fimCoberto > 0 ? fimCoberto + 60 : 0);
    const fim = inicio + Math.max(1, Math.round(Number(regra.duracao_horas) || 24)) * 3600;

    const cat = await catalogoTT(ac, Math.max(10_000, limite - 20_000));
    if (!cat.completo) r.aviso = "A loja tem muitos produtos: nesta rodada o robô olhou só os primeiros.";
    const ctx = await carregarContexto(regra.store_id, regra.shop_id, cat.skus);
    const candidatos = regra.so_promo_auto ? cat.skus.filter((s) => promoAutoAtiva(baseDoSku(s, ctx).produto)) : cat.skus;
    r.considerados = candidatos.length;
    if (!candidatos.length) {
      r.aviso = regra.so_promo_auto ? "Nenhum produto com “Promo auto” ligado e margem definida no armazém." : "A loja não tem produtos ativos.";
      return await guardar(regra, r);
    }

    const ocupados = await ocupadosNoPeriodo(ac, lista, inicio, fim, regra.tipo);
    const plano = planejarItens(candidatos, ctx, { modo: "maximo", teto: Number(regra.desconto_teto) || 15 }, regra.tipo, ocupados);
    const entram = plano.filter((i) => i.ok);
    r.entram = entram.length;
    const rotulo = (i: ItemPlano) => (i.variacao ? `${i.titulo} (${i.variacao})` : i.titulo);
    r.pulados = plano.filter((i) => !i.ok).slice(0, 60).map((i) => ({ nome: rotulo(i), motivo: i.motivo }));
    r.amostra = entram.slice(0, 12).map((i) => ({ nome: rotulo(i), preco: i.preco, preco_promo: i.preco_promo ?? 0, desconto: i.desconto ?? 0, margem: i.margem ?? 0 }));
    if (!entram.length) {
      r.aviso = r.aviso || "Nenhum produto passou na trava de margem: nada foi criado.";
      return await guardar(regra, r);
    }
    if (o.simular) {
      r.aviso = `Simulação: a promoção começaria em ${emBrasilia(inicio)} e iria até ${emBrasilia(fim)}. Nada foi criado na TikTok.`;
      return r;
    }

    const titulo = `${marca}${tituloBrasilia(inicio)}`.slice(0, 50);
    const c = await criarPromocaoTT(ac, { titulo, tipo: regra.tipo, inicio, fim }, entram);
    r.criada = { id: c.activity_id, titulo, inicio, fim, itens: c.enviados };
    r.erros.push(...c.erros);
    if (c.enviados === 0) r.aviso = "A TikTok não aceitou nenhum produto: a promoção vazia foi encerrada.";
  } catch (e) {
    r.erros.push(textoErro(e));
  }
  return o.simular ? r : await guardar(regra, r);
}

async function guardar(regra: RegraTT, r: ResultadoRegra): Promise<ResultadoRegra> {
  if (r.simulacao) return r;
  await supabaseAdmin()
    .from("tiktok_promo_rules")
    .update({ ultima_execucao: r.em, ultimo_resultado: r, total_criadas: (regra.total_criadas ?? 0) + (r.criada && r.criada.itens > 0 ? 1 : 0) })
    .eq("id", regra.id);
  return r;
}
