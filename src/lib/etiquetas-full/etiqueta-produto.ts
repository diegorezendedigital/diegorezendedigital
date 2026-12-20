// Etiquetas de produto do Full: código de barras (Code 128) do Código ML, SKU e título.
// Gera o PDF direto no navegador (A4 com 18 por folha ou rolo térmico de 2 colunas 40 × 25 mm).

import { codificarCode128 } from "@/lib/zpl/codigos";

export interface EtiquetaProduto {
  codigo: string;
  sku: string;
  titulo: string;
  copias: number;
}

export type Modo = "a4" | "rolo";

export interface Opcoes {
  modo: Modo;
  /** A4: número da primeira etiqueta livre na folha (1 a 18). */
  a4Inicio: number;
  /** A4: ajuste fino em mm. */
  dx: number;
  dy: number;
  contorno: boolean;
  /** A4: cada produto começa numa folha nova. */
  folhaPorProduto: boolean;
  /** Rolo: largura total do papel e espaço entre as duas colunas, em mm. */
  roloLargura: number;
  roloEspaco: number;
  /** Rolo: cada produto começa numa linha nova. */
  linhaPorProduto: boolean;
  dpi: 203 | 300;
  /** Número do envio, escrito pequeno em cada etiqueta. */
  frete: string;
}

export const OPCOES_PADRAO: Opcoes = {
  modo: "a4",
  a4Inicio: 1,
  dx: 0,
  dy: 0,
  contorno: false,
  folhaPorProduto: false,
  roloLargura: 83,
  roloEspaco: 3,
  linhaPorProduto: true,
  dpi: 203,
  frete: "",
};

interface Ret {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Txt {
  x: number;
  y: number;
  tam: number;
  negrito: boolean;
  texto: string;
  /** Texto discreto (cinza), como o crédito da ferramenta. */
  cinza?: boolean;
}
export interface Pagina {
  largura: number;
  altura: number;
  barras: Ret[];
  textos: Txt[];
  contornos: Ret[];
}

// Larguras da Helvetica (ASCII 32 a 126, em 1/1000 de em).
const LARG = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278,
  278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
  556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const MM_PT = 25.4 / 72;
export const CREDITO = "gerado por: diegorezendedigital.com.br";

/** Deixa só caracteres que a fonte padrão do PDF (Latin-1) desenha. */
export function limpar(t: string): string {
  let r = "";
  for (const ch of t.replace(/\s+/g, " ").trim()) {
    const c = ch.charCodeAt(0);
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) r += ch;
    else {
      const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      r += /^[\x20-\x7e]$/.test(base) ? base : c === 0x2013 || c === 0x2014 ? "-" : "?";
    }
  }
  return r;
}

function larg(t: string, tam: number, negrito: boolean): number {
  let s = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    s += c >= 32 && c <= 126 ? LARG[c - 32] : 556;
  }
  return (s / 1000) * tam * MM_PT * (negrito ? 1.07 : 1);
}

function quebrar(t: string, tam: number, max: number, linhas: number): string[] {
  const out: string[] = [];
  let atual = "";
  let cortou = false;
  for (const palavra of t.split(" ").filter(Boolean)) {
    let p = palavra;
    if (cortou) break;
    const teste = atual ? atual + " " + p : p;
    if (larg(teste, tam, false) <= max) {
      atual = teste;
      continue;
    }
    if (atual) {
      out.push(atual);
      atual = "";
      if (out.length === linhas) {
        cortou = true;
        break;
      }
    }
    while (larg(p, tam, false) > max && p.length > 1) {
      let n = p.length - 1;
      while (n > 1 && larg(p.slice(0, n), tam, false) > max) n--;
      out.push(p.slice(0, n));
      p = p.slice(n);
      if (out.length === linhas) {
        cortou = true;
        break;
      }
    }
    atual = p;
  }
  if (!cortou && atual) {
    if (out.length < linhas) out.push(atual);
    else cortou = true;
  }
  if (cortou && out.length) {
    let l = out[out.length - 1];
    while (l.length > 1 && larg(l + "...", tam, false) > max) l = l.slice(0, -1);
    out[out.length - 1] = l + "...";
  }
  return out.length ? out : [""];
}

/** Desenha uma etiqueta de w × h mm com o canto inferior esquerdo em (ox, oy). */
function etiqueta(p: Pagina, e: EtiquetaProduto, n: number, frete: string, ox: number, oy: number, w: number, h: number, a4: boolean, dpi: number) {
  const margem = a4 ? 3 : 1.5;
  const util = w - 2 * margem;
  const lin = codificarCode128(e.codigo, false);
  const mods = lin.corridas.reduce((a, b) => a + b, 0);
  const passo = a4 ? 25.4 / 300 : 25.4 / dpi;
  // largura do módulo: múltiplo do ponto da impressora (barras nítidas), no máximo o que cabe
  const maxMod = util / mods;
  const mw = Math.floor(maxMod / (a4 ? passo : passo * 2)) * (a4 ? passo : passo * 2) || maxMod;
  const total = mods * mw;
  let x = ox + (w - total) / 2;
  const altBarras = a4 ? 17 : 9.5;
  const yBarras = oy + h - margem - altBarras;
  lin.corridas.forEach((c, i) => {
    if (i % 2 === 0) p.barras.push({ x, y: yBarras, w: c * mw, h: altBarras });
    x += c * mw;
  });
  const centro = (t: string, tam: number, neg: boolean, y: number) =>
    p.textos.push({ x: ox + (w - larg(t, tam, neg)) / 2, y: oy + y, tam, negrito: neg, texto: t });
  const cod = limpar(e.codigo);
  const sku = limpar(e.sku);
  const tit = limpar(e.titulo);
  const num = (frete ? limpar(frete) + " · " : "") + n + "/" + e.copias;
  if (a4) {
    centro(cod, 12, true, 22.2);
    let y = 17.6;
    if (sku) {
      const s = larg("SKU: " + sku, 9, false) > util ? sku : "SKU: " + sku;
      centro(quebrar(s, 9, util, 1)[0], 9, false, y);
      y = 13.6;
    }
    quebrar(tit, 8, util, 3).forEach((l, i) => centro(l, 8, false, y - i * 3.1));
    centro(num, 6, false, 3.6);
    p.textos.push({ x: ox + (w - larg(CREDITO, 5, false)) / 2, y: oy + 1.3, tam: 5, negrito: false, texto: CREDITO, cinza: true });
  } else {
    centro(cod, 9, true, 10.4);
    let y = 4.3;
    if (sku) {
      centro(quebrar("SKU: " + sku, 6, util, 1)[0], 6, false, 7.2);
    }
    quebrar(tit, 5.5, util, 2).forEach((l, i) => centro(l, 5.5, false, y - i * 2.0));
    p.textos.push({ x: ox + margem, y: oy + 0.8, tam: 4, negrito: false, texto: num });
    p.textos.push({ x: ox + w - margem - larg(CREDITO, 3, false), y: oy + 0.8, tam: 3, negrito: false, texto: CREDITO, cinza: true });
  }
}

const A4L = 63.5;
const A4A = 46.6;

export function montarPaginas(itens: EtiquetaProduto[], o: Opcoes): Pagina[] {
  const lista = itens.filter((i) => i.copias > 0 && i.codigo);
  const a4 = o.modo === "a4";
  const porPagina = a4 ? 18 : 2;
  const slots: ({ e: EtiquetaProduto; n: number } | null)[] = [];
  if (a4) for (let i = 1; i < Math.min(18, Math.max(1, Math.round(o.a4Inicio))); i++) slots.push(null);
  for (const it of lista) {
    for (let c = 0; c < it.copias; c++) slots.push({ e: it, n: c + 1 });
    const quebra = a4 ? o.folhaPorProduto : o.linhaPorProduto;
    while (quebra && slots.length % porPagina !== 0) slots.push(null);
  }
  const paginas: Pagina[] = [];
  const nPag = Math.ceil(slots.length / porPagina);
  for (let n = 0; n < nPag; n++) {
    const p: Pagina = a4
      ? { largura: 210, altura: 297, barras: [], textos: [], contornos: [] }
      : { largura: o.roloLargura, altura: 25, barras: [], textos: [], contornos: [] };
    for (let k = 0; k < porPagina; k++) {
      const e = slots[n * porPagina + k];
      let ox: number, oy: number, w: number, h: number;
      if (a4) {
        const col = k % 3;
        const lin = Math.floor(k / 3);
        w = A4L;
        h = A4A;
        ox = 7.25 + col * 66 + o.dx;
        oy = 297 - 8.7 - (lin + 1) * A4A - o.dy;
      } else {
        w = 40;
        h = 25;
        ox = (o.roloLargura - 2 * w - o.roloEspaco) / 2 + k * (w + o.roloEspaco);
        oy = 0;
      }
      if (o.contorno) p.contornos.push({ x: ox, y: oy, w, h });
      if (e) etiqueta(p, e.e, e.n, o.frete, ox, oy, w, h, a4, o.dpi);
    }
    paginas.push(p);
  }
  return paginas;
}

function esc(t: string): string {
  return t.replace(/[\\()]/g, (c) => "\\" + c);
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
const pt = (mm: number) => f(mm / MM_PT);

export function gerarPdf(paginas: Pagina[]): Uint8Array {
  const objs: string[] = [];
  const n = paginas.length;
  // 1 catálogo, 2 páginas, 3 e 4 fontes, depois (página, conteúdo) para cada página
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  const kids = paginas.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  paginas.forEach((p, i) => {
    let c = "0 g\n";
    for (const b of p.barras) c += `${pt(b.x)} ${pt(b.y)} ${pt(b.w)} ${pt(b.h)} re\n`;
    if (p.barras.length) c += "f\n";
    for (const t of p.textos) {
      c += `BT ${t.cinza ? "0.45 g" : "0 g"} /${t.negrito ? "F2" : "F1"} ${f(t.tam)} Tf ${pt(t.x)} ${pt(t.y)} Td (${esc(t.texto)}) Tj ET\n`;
    }
    if (p.contornos.length) {
      c += "0.6 G 0.4 w\n";
      for (const b of p.contornos) c += `${pt(b.x)} ${pt(b.y)} ${pt(b.w)} ${pt(b.h)} re\n`;
      c += "S\n";
    }
    objs[5 + i * 2] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(p.largura)} ${pt(p.altura)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objs[6 + i * 2] = `<< /Length ${c.length} >>\nstream\n${c}endstream`;
  });
  let out = "%PDF-1.4\n";
  const pos: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    pos[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(pos[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}

const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Pré-visualização da página, desenhada a partir dos mesmos dados do PDF. */
export function paginaSvg(p: Pagina): string {
  const H = p.altura;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(p.largura)} ${f(H)}" width="100%" role="img" aria-label="Pré-visualização">`;
  s += `<rect width="${f(p.largura)}" height="${f(H)}" fill="#fff"/>`;
  for (const b of p.contornos) {
    s += `<rect x="${f(b.x)}" y="${f(H - b.y - b.h)}" width="${f(b.w)}" height="${f(b.h)}" fill="none" stroke="#bbb" stroke-width="0.2"/>`;
  }
  let d = "";
  for (const b of p.barras) d += `M${f(b.x)} ${f(H - b.y - b.h)}h${f(b.w)}v${f(b.h)}h${f(-b.w)}z`;
  if (d) s += `<path d="${d}" fill="#000"/>`;
  for (const t of p.textos) {
    s += `<text x="${f(t.x)}" y="${f(H - t.y)}" font-family="Helvetica,Arial,sans-serif" font-size="${f(t.tam * MM_PT)}" ${t.negrito ? 'font-weight="bold"' : ""}${t.cinza ? ' fill="#777"' : ""}>${xml(t.texto)}</text>`;
  }
  return s + "</svg>";
}
