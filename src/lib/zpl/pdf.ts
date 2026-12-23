// Gerador de PDF mínimo: cada etiqueta entra como uma imagem em tons de cinza.
// Nada é enviado para fora; o arquivo é montado aqui, no navegador.

/**
 * "100x150": uma etiqueta por página, com a página em 100 × 150 mm (impressora térmica).
 * "a4": folha A4 dividida em 4 partes (2 × 2), com uma etiqueta 100 × 150 em cada (impressora comum).
 */
export type FormatoPdf = "100x150" | "a4";

const PADRAO_L_MM = 100;
const PADRAO_A_MM = 150;
/** Uma das 4 partes da folha A4 (210 × 297 mm). */
const PARTE_L_MM = 105;
const PARTE_A_MM = 148.5;

/** A etiqueta tem o tamanho de 100 × 150 mm? Aceita até 8% de diferença (4 × 6 pol = 101,6 × 152,4 mm). */
export function ehTamanhoPadrao(larguraMm: number, alturaMm: number): boolean {
  return Math.abs(larguraMm / PADRAO_L_MM - 1) <= 0.08 && Math.abs(alturaMm / PADRAO_A_MM - 1) <= 0.08;
}

/** Quanto a etiqueta encolhe para caber numa parte da folha A4 (1 = tamanho real). */
export function escalaNaFolha(larguraMm: number, alturaMm: number): number {
  return Math.min(1, PARTE_L_MM / larguraMm, PARTE_A_MM / alturaMm);
}

export interface ImagemPdf {
  largura: number;
  altura: number;
  filtro: "flate" | "rle";
  dados: Uint8Array;
  /** Tamanho físico da etiqueta. */
  larguraMm: number;
  alturaMm: number;
  /** Etiqueta girada: a página continua 100 × 150 mm e o desenho se ajusta a ela. */
  encaixar?: boolean;
  /** Etiqueta deitada que não é girada: tamanho real, no alto da página 100 × 150 mm (ex.: volume da Magalu). */
  noTopo?: boolean;
}

/** Compactação RunLength do PDF: serve de reserva quando o navegador não tem CompressionStream. */
function runLength(src: Uint8Array): Uint8Array {
  const n = src.length;
  const out = new Uint8Array(n + Math.ceil(n / 128) + 2);
  let i = 0;
  let o = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && src[j] === src[i] && j - i < 128) j++;
    const rep = j - i;
    if (rep >= 2) {
      out[o++] = 257 - rep;
      out[o++] = src[i];
      i = j;
    } else {
      let k = i + 1;
      while (k < n && k - i < 128 && !(k + 1 < n && src[k] === src[k + 1])) k++;
      out[o++] = k - i - 1;
      out.set(src.subarray(i, k), o);
      o += k - i;
      i = k;
    }
  }
  out[o++] = 128;
  return out.slice(0, o);
}

interface FluxoCompressao {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}

export async function comprimirCinza(cinza: Uint8Array): Promise<{ filtro: "flate" | "rle"; dados: Uint8Array }> {
  const CS = (globalThis as unknown as { CompressionStream?: new (formato: string) => FluxoCompressao }).CompressionStream;
  if (CS) {
    try {
      const cs = new CS("deflate");
      const escrita = (async () => {
        const w = cs.writable.getWriter();
        await w.write(cinza);
        await w.close();
      })();
      const buf = await new Response(cs.readable as unknown as BodyInit).arrayBuffer();
      await escrita;
      return { filtro: "flate", dados: new Uint8Array(buf) };
    } catch {
      // cai para a compactação simples
    }
  }
  return { filtro: "rle", dados: runLength(cinza) };
}

const PT_POR_MM = 72 / 25.4;
const A4_L = 210 * PT_POR_MM;
const A4_A = 297 * PT_POR_MM;

function num(v: number): string {
  return (Math.round(v * 1000) / 1000).toString();
}

const CREDITO = "gerado por: diegorezendedigital.com.br";

interface Colocada {
  imagem: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Pagina {
  largura: number;
  altura: number;
  itens: Colocada[];
}

function paginar(imagens: ImagemPdf[], sequencia: number[], formato: FormatoPdf): Pagina[] {
  const paginas: Pagina[] = [];
  if (formato === "100x150") {
    const pgL = PADRAO_L_MM * PT_POR_MM;
    const pgA = PADRAO_A_MM * PT_POR_MM;
    for (const k of sequencia) {
      const im = imagens[k];
      const w0 = im.larguraMm * PT_POR_MM;
      const h0 = im.alturaMm * PT_POR_MM;
      if (im.noTopo) {
        const e = Math.min(1, pgL / w0, pgA / h0);
        paginas.push({ largura: pgL, altura: pgA, itens: [{ imagem: k, x: (pgL - w0 * e) / 2, y: pgA - h0 * e, w: w0 * e, h: h0 * e }] });
        continue;
      }
      if (!im.encaixar && !ehTamanhoPadrao(im.larguraMm, im.alturaMm)) {
        // etiqueta de outro tamanho: a página fica do tamanho dela (a tela avisa)
        paginas.push({ largura: w0, altura: h0, itens: [{ imagem: k, x: 0, y: 0, w: w0, h: h0 }] });
        continue;
      }
      // quase 100 × 150 (ex.: 4 × 6 pol): a página é exatamente 100 × 150 mm e a etiqueta entra inteira, centralizada
      const esc = Math.min(pgL / w0, pgA / h0);
      const w = w0 * esc;
      const h = h0 * esc;
      paginas.push({ largura: pgL, altura: pgA, itens: [{ imagem: k, x: (pgL - w) / 2, y: (pgA - h) / 2, w, h }] });
    }
    return paginas;
  }
  // A4 dividida em 4 partes (2 × 2): uma etiqueta em cada, centralizada, sem aumentar
  const parteL = A4_L / 2;
  const parteA = A4_A / 2;
  for (let i = 0; i < sequencia.length; i += 4) {
    const pg: Pagina = { largura: A4_L, altura: A4_A, itens: [] };
    for (let q = 0; q < 4 && i + q < sequencia.length; q++) {
      const k = sequencia[i + q];
      const im = imagens[k];
      const w0 = im.larguraMm * PT_POR_MM;
      const h0 = im.alturaMm * PT_POR_MM;
      const esc = Math.min(1, parteL / w0, parteA / h0);
      const w = w0 * esc;
      const h = h0 * esc;
      const topo = Math.floor(q / 2) * parteA + (parteA - h) / 2;
      const x = (q % 2) * parteL + (parteL - w) / 2;
      pg.itens.push({ imagem: k, x, y: A4_A - topo - h, w, h });
    }
    paginas.push(pg);
  }
  return paginas;
}

/** Monta o PDF. `sequencia` lista, na ordem de impressão, o índice da imagem de cada etiqueta (pode repetir). */
export function montarPdf(imagens: ImagemPdf[], sequencia: number[], formato: FormatoPdf): Blob {
  const paginas = paginar(imagens, sequencia, formato);
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  const offsets: number[] = [];
  let tam = 0;
  const texto = (s: string) => {
    const b = enc.encode(s);
    partes.push(b);
    tam += b.length;
  };
  const bin = (b: Uint8Array) => {
    partes.push(b);
    tam += b.length;
  };
  const objeto = (n: number) => {
    offsets[n] = tam;
    texto(`${n} 0 obj\n`);
  };

  const nImg = imagens.length;
  const idImagem = (k: number) => 3 + k;
  const idConteudo = (p: number) => 3 + nImg + 2 * p;
  const idPagina = (p: number) => 4 + nImg + 2 * p;
  const idInfo = 3 + nImg + 2 * paginas.length;
  const total = idInfo + 1;

  texto("%PDF-1.4\n");
  bin(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  objeto(1);
  texto("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objeto(2);
  texto(`<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, p) => `${idPagina(p)} 0 R`).join(" ")}] >>\nendobj\n`);

  for (let k = 0; k < nImg; k++) {
    const im = imagens[k];
    objeto(idImagem(k));
    texto(
      `<< /Type /XObject /Subtype /Image /Width ${im.largura} /Height ${im.altura} /ColorSpace /DeviceGray /BitsPerComponent 8 ` +
        `/Filter ${im.filtro === "flate" ? "/FlateDecode" : "/RunLengthDecode"} /Length ${im.dados.length} >>\nstream\n`,
    );
    bin(im.dados);
    texto("\nendstream\nendobj\n");
  }

  paginas.forEach((pg, p) => {
    const usadas = Array.from(new Set(pg.itens.map((i) => i.imagem)));
    const fluxo = pg.itens
      .map((i) => {
        const tam = 6;
        const larg = CREDITO.length * tam * 0.5;
        const x = i.x + (i.w - larg) / 2;
        return (
          `q ${num(i.w)} 0 0 ${num(i.h)} ${num(i.x)} ${num(i.y)} cm /Im${i.imagem} Do Q\n` +
          `BT 0.45 g /F1 ${tam} Tf ${num(x)} ${num(i.y + 3)} Td (${CREDITO}) Tj ET`
        );
      })
      .join("\n");
    objeto(idConteudo(p));
    texto(`<< /Length ${enc.encode(fluxo).length} >>\nstream\n${fluxo}\nendstream\nendobj\n`);
    objeto(idPagina(p));
    texto(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pg.largura)} ${num(pg.altura)}] /Contents ${idConteudo(p)} 0 R ` +
        `/Resources << /XObject << ${usadas.map((k) => `/Im${k} ${idImagem(k)} 0 R`).join(" ")} >> /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>\nendobj\n`,
    );
  });

  objeto(idInfo);
  texto("<< /Producer (Diego Rezende Digital) /Title (Etiquetas) >>\nendobj\n");

  const xref = tam;
  let tabela = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) tabela += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  texto(tabela);
  texto(`trailer\n<< /Size ${total} /Root 1 0 R /Info ${idInfo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes as unknown as BlobPart[], { type: "application/pdf" });
}
