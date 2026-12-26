import { ML_API, getAccessToken, mlGet } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import { supabaseAdmin } from "@/lib/server/supabase-admin";

// Fotos de um anúncio a partir do link (para o PDF da calculadora). O servidor só acessa sites de marketplace
// e CDNs de imagem conhecidos, por https: um link qualquer não faz o servidor buscar endereço interno nem de terceiros.

const HOSTS_ANUNCIO = [
  "mercadolivre.com.br",
  "mercadolivre.com",
  "mercadolibre.com",
  "meli.la",
  "shopee.com.br",
  "shp.ee",
  "tiktok.com",
  "amazon.com.br",
  "amzn.to",
  "magazineluiza.com.br",
  "magalu.com",
  "shein.com",
  "shein.com.br",
  "americanas.com.br",
  "casasbahia.com.br",
  "pontofrio.com.br",
  "extra.com.br",
  "kabum.com.br",
  "aliexpress.com",
];
const HOSTS_FOTO = [
  "mlstatic.com",
  "mercadolibre.com",
  "mercadolivre.com.br",
  "susercontent.com",
  "shopee.com.br",
  "ibyteimg.com",
  "byteimg.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "media-amazon.com",
  "ssl-images-amazon.com",
  "mlcdn.com.br",
  "magazineluiza.com.br",
  "ltwebstatic.com",
  "shein.com",
  "americanas.com.br",
  "b2wdigital.com",
  "casasbahia.com.br",
  "kabum.com.br",
  "alicdn.com",
  "aliexpress-media.com",
];

const doHost = (h: string, lista: string[]) => lista.some((d) => h === d || h.endsWith(`.${d}`));

function urlSegura(texto: string, lista: string[]): URL | null {
  try {
    const u = new URL(texto.trim());
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    return doHost(u.hostname.toLowerCase(), lista) ? u : null;
  } catch {
    return null;
  }
}

export const fotoPermitida = (texto: string) => urlSegura(texto, HOSTS_FOTO);

const NAVEGADOR = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept-Language": "pt-BR,pt;q=0.9",
};

// GET seguindo redirecionamentos só entre hosts permitidos (links curtos dos marketplaces redirecionam)
export async function pegarSeguro(texto: string, lista: string[], aceitar: string, limiteBytes: number): Promise<{ url: URL; tipo: string; dados: ArrayBuffer } | null> {
  let u = urlSegura(texto, lista);
  for (let salto = 0; u && salto < 5; salto++) {
    const res = await fetch(u.toString(), { headers: { ...NAVEGADOR, Accept: aceitar }, redirect: "manual", signal: AbortSignal.timeout(15000) });
    if (res.status >= 300 && res.status < 400) {
      const prox = res.headers.get("location");
      u = prox ? urlSegura(new URL(prox, u).toString(), lista) : null;
      continue;
    }
    if (!res.ok) return null;
    const tamanho = Number(res.headers.get("content-length") || 0);
    if (tamanho > limiteBytes) return null;
    const dados = await res.arrayBuffer();
    if (dados.byteLength > limiteBytes) return null;
    return { url: u, tipo: res.headers.get("content-type") ?? "", dados };
  }
  return null;
}

// Uma foto (bytes), só de CDN de imagem conhecida; SVG fica de fora (pode levar script)
export async function baixarFoto(texto: string): Promise<{ tipo: string; dados: ArrayBuffer } | null> {
  const r = await pegarSeguro(texto, HOSTS_FOTO, "image/avif,image/webp,image/png,image/jpeg,image/*", 4_000_000).catch(() => null);
  if (!r || !/^image\//i.test(r.tipo) || /svg/i.test(r.tipo)) return null;
  return { tipo: r.tipo.split(";")[0], dados: r.dados };
}

export type FotosAnuncio = { titulo: string; fotos: string[]; origem: string };

const unicas = (l: (string | undefined | null)[]) =>
  Array.from(new Set(l.filter((x): x is string => !!x && !!fotoPermitida(x)))).slice(0, 8);

// Mercado Livre: anúncio (MLB-123…, ou wid= na página do catálogo) ou produto de catálogo (/p/MLB123)
async function fotosML(storeId: string, u: URL): Promise<FotosAnuncio | null> {
  const tudo = decodeURIComponent(u.toString());
  const wid = /[?&#]wid=(MLB\d+)/i.exec(tudo);
  const catalogo = /\/p\/(MLB\d+)/i.exec(tudo);
  const item = /(MLB)-?(\d{6,})/i.exec(u.pathname + u.search);
  const caminho = wid ? `/items/${wid[1].toUpperCase()}` : catalogo ? `/products/${catalogo[1].toUpperCase()}` : item ? `/items/MLB${item[2]}` : "";
  if (!caminho) return null;
  type Resp = { title?: string; name?: string; pictures?: { secure_url?: string; url?: string }[] };
  let j: Resp | null = null;
  const token = await getAccessToken(storeId).catch(() => null);
  if (token) j = await mlGet<Resp>(token, caminho).catch(() => null);
  if (!j) {
    const r = await fetch(`${ML_API}${caminho}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    j = r && r.ok ? ((await r.json().catch(() => null)) as Resp | null) : null;
  }
  if (!j) return null;
  const fotos = unicas((j.pictures ?? []).map((p) => p.secure_url || p.url));
  return fotos.length ? { titulo: j.title || j.name || "", fotos, origem: "Mercado Livre" } : null;
}

// Shopee: só quando a loja do link está conectada aqui (a Shopee não abre os dados de anúncio de outras lojas)
async function fotosShopee(storeId: string, u: URL): Promise<FotosAnuncio | null> {
  const m = /-i\.(\d+)\.(\d+)/.exec(u.pathname) || /\/product\/(\d+)\/(\d+)/.exec(u.pathname);
  if (!m) return null;
  const token = await tokenShopee(storeId, m[1]).catch(() => null);
  if (!token) return null;
  type Resp = { response?: { item_list?: { item_name?: string; image?: { image_url_list?: string[] } }[] } };
  const r = await shopeeGet<Resp>(token, m[1], "/api/v2/product/get_item_base_info", { item_id_list: m[2] }).catch(() => null);
  const it = r?.response?.item_list?.[0];
  const fotos = unicas(it?.image?.image_url_list ?? []);
  return fotos.length ? { titulo: it?.item_name ?? "", fotos, origem: "Shopee" } : null;
}

// TikTok Shop: só quando o produto é de uma loja conectada aqui
async function fotosTikTok(storeId: string, u: URL): Promise<FotosAnuncio | null> {
  const m = /\/(?:product|pdp)\/(?:[^/]*\/)?(\d{12,})/.exec(u.pathname) || /[?&]product_id=(\d{12,})/.exec(u.search);
  if (!m) return null;
  const { data: lojas } = await supabaseAdmin().from("tiktok_connections").select("shop_id").eq("store_id", storeId);
  for (const l of (lojas ?? []) as { shop_id: string }[]) {
    const ac = await tokenTikTok(storeId, String(l.shop_id)).catch(() => null);
    if (!ac) continue;
    type Resp = { title?: string; main_images?: { urls?: string[] }[] };
    const d = await ttsRequest<Resp>("GET", `/product/202309/products/${m[1]}`, ac.token, { shopCipher: ac.cipher }).catch(() => null);
    const fotos = unicas((d?.main_images ?? []).map((x) => x.urls?.[0]));
    if (fotos.length) return { titulo: d?.title ?? "", fotos, origem: "TikTok Shop" };
  }
  return null;
}

// Qualquer marketplace da lista: as fotos que a própria página declara para compartilhamento (og:image)
async function fotosDaPagina(u: URL): Promise<FotosAnuncio | null> {
  const r = await pegarSeguro(u.toString(), HOSTS_ANUNCIO, "text/html,application/xhtml+xml", 3_000_000).catch(() => null);
  if (!r || !/html/i.test(r.tipo)) return null;
  const html = new TextDecoder("utf-8").decode(r.dados);
  const fotos: string[] = [];
  let titulo = "";
  const re = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const nome = (/(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag) || ["", ""])[1].toLowerCase();
    const conteudo = (/content\s*=\s*["']([^"']*)["']/i.exec(tag) || ["", ""])[1].replace(/&amp;/g, "&");
    if (!conteudo) continue;
    if (nome === "og:image" || nome === "og:image:secure_url" || nome === "twitter:image") fotos.push(new URL(conteudo, r.url).toString());
    if (!titulo && nome === "og:title") titulo = conteudo;
  }
  const lista = unicas(fotos);
  return lista.length ? { titulo, fotos: lista, origem: r.url.hostname } : null;
}

// Links curtos de compartilhamento (app do marketplace): segue os redirecionamentos até o anúncio, só entre hosts permitidos
const CURTOS = ["shp.ee", "amzn.to", "meli.la", "s.shopee.com.br", "vt.tiktok.com", "vm.tiktok.com"];
async function resolverLink(u: URL): Promise<URL> {
  const h = u.hostname.toLowerCase();
  const curto = doHost(h, CURTOS) || ((h === "mercadolivre.com" || h === "www.mercadolivre.com") && u.pathname.startsWith("/sec/"));
  if (!curto) return u;
  let atual = u;
  for (let i = 0; i < 5; i++) {
    const res = await fetch(atual.toString(), { headers: NAVEGADOR, redirect: "manual", signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!res) break;
    await res.body?.cancel().catch(() => undefined);
    if (res.status < 300 || res.status >= 400) break;
    const prox = res.headers.get("location");
    const n = prox ? urlSegura(new URL(prox, atual).toString(), HOSTS_ANUNCIO) : null;
    if (!n) break;
    atual = n;
  }
  return atual;
}

export type ResultadoFotos = { ok: true; dados: FotosAnuncio } | { ok: false; mensagem: string };

export async function fotosDoAnuncio(storeId: string, link: string): Promise<ResultadoFotos> {
  const u0 = urlSegura(link, HOSTS_ANUNCIO);
  if (!u0) return { ok: false, mensagem: "Cole o link de um anúncio do Mercado Livre, Shopee, TikTok Shop, Amazon, Magalu, Shein, Americanas ou Casas Bahia (começando com https://)." };
  const u = await resolverLink(u0);
  const h = u.hostname.toLowerCase();
  const tentativas: (() => Promise<FotosAnuncio | null>)[] = [];
  if (doHost(h, ["mercadolivre.com.br", "mercadolivre.com", "mercadolibre.com"])) tentativas.push(() => fotosML(storeId, u));
  if (doHost(h, ["shopee.com.br"])) tentativas.push(() => fotosShopee(storeId, u));
  if (doHost(h, ["tiktok.com"])) tentativas.push(() => fotosTikTok(storeId, u));
  tentativas.push(() => fotosDaPagina(u));
  for (const t of tentativas) {
    const r = await t().catch(() => null);
    if (r) return { ok: true, dados: r };
  }
  return {
    ok: false,
    mensagem: doHost(h, ["shopee.com.br", "tiktok.com", "shp.ee"])
      ? "Não consegui pegar as fotos deste anúncio. Na Shopee e na TikTok Shop, as fotos vêm quando o anúncio é de uma loja conectada aqui. Você também pode enviar as fotos do computador."
      : "Não consegui pegar as fotos deste anúncio. Confira o link ou envie as fotos do computador.",
  };
}
