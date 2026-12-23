// Junta tudo: lê os arquivos, interpreta o ZPL, desenha cada etiqueta e monta o PDF.

import { lerZip } from "./compactacao";
import { canvasParaCinza, desenharRotulo, miniatura } from "./desenho";
import { interpretarZpl } from "./interpretador";
import { comprimirCinza, ehTamanhoPadrao, escalaNaFolha, montarPdf, type FormatoPdf, type ImagemPdf } from "./pdf";

export interface EntradaZpl {
  nome: string;
  texto: string;
}

export interface OpcoesConversao {
  formato: FormatoPdf;
  /** Pontos por milímetro da impressora (8 = 203 dpi, 12 = 300 dpi, 24 = 600 dpi). 0 = descobrir pelo tamanho da etiqueta. */
  dpmm: number;
  /** Repete a etiqueta conforme a quantidade pedida no ZPL (^PQ). */
  repetir: boolean;
  /** Gira todas as etiquetas 90° no sentido horário (as deitadas sempre são giradas). */
  girar?: boolean;
  /** Altura, em mm, das etiquetas cujo ZPL não traz ^LL (ex.: a etiqueta de volume da Magalu). */
  alturaSemLLmm?: number;
  /** Não gira as etiquetas deitadas: no 100 × 150 elas ficam no tamanho real, no alto da página (ex.: volume da Magalu). */
  semGirar?: boolean;
}

export interface Previa {
  url: string;
  larguraMm: number;
  alturaMm: number;
  copias: number;
  arquivo: string;
}

export interface Conversao {
  pdf: Blob;
  paginas: number;
  etiquetas: number;
  previas: Previa[];
  avisos: string[];
}

export const LIMITE_ETIQUETAS = 1000;

/** O ZPL não diz a resolução: escolhe a que deixa a etiqueta mais perto de 10 cm de largura (o tamanho mais comum). */
function escolherDpmm(largura: number): number {
  let melhor = 8;
  let dist = Infinity;
  for (const d of [8, 12, 24]) {
    const dd = Math.abs(largura / d - 100);
    if (dd < dist - 1e-9) {
      dist = dd;
      melhor = d;
    }
  }
  return melhor;
}

function decodificar(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function pareceZpl(texto: string): boolean {
  return /\^XA/i.test(texto) || /\^F[OT]\s*\d/i.test(texto);
}

/** Lê os arquivos escolhidos (.txt, .zpl ou .zip com vários) e devolve os textos que parecem ZPL. */
export async function lerArquivos(arquivos: File[]): Promise<{ entradas: EntradaZpl[]; ignorados: string[] }> {
  const entradas: EntradaZpl[] = [];
  const ignorados: string[] = [];
  for (const f of arquivos) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const ehZip = /\.zip$/i.test(f.name) || (bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);
    if (ehZip) {
      let itens;
      try {
        itens = lerZip(bytes);
      } catch {
        ignorados.push(f.name);
        continue;
      }
      let achou = false;
      for (const it of itens) {
        if (/\.(png|jpe?g|gif|pdf|bmp)$/i.test(it.nome)) continue;
        const t = decodificar(it.dados);
        if (pareceZpl(t)) {
          entradas.push({ nome: it.nome, texto: t });
          achou = true;
        }
      }
      if (!achou) ignorados.push(f.name);
    } else {
      const t = decodificar(bytes);
      if (pareceZpl(t)) entradas.push({ nome: f.name, texto: t });
      else ignorados.push(f.name);
    }
  }
  return { entradas, ignorados };
}

const respirar = () => new Promise<void>((r) => setTimeout(r, 0));

const mm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");

export async function converterZpl(
  entradas: EntradaZpl[],
  opc: OpcoesConversao,
  progresso?: (feitas: number, total: number) => void,
): Promise<Conversao> {
  const avisos = new Set<string>();
  const rotulos: { rotulo: ReturnType<typeof interpretarZpl>["rotulos"][number]; arquivo: string; dpmm: number }[] = [];
  for (const e of entradas) {
    let dpmm = opc.dpmm > 0 ? opc.dpmm : 8;
    let r = interpretarZpl(e.texto, { dpmm, alturaSemLLmm: opc.alturaSemLLmm });
    if (opc.dpmm <= 0 && r.rotulos.length) {
      const d = escolherDpmm(r.rotulos[0].largura);
      if (d !== dpmm) {
        dpmm = d;
        r = interpretarZpl(e.texto, { dpmm, alturaSemLLmm: opc.alturaSemLLmm });
      }
    }
    r.avisos.forEach((a) => avisos.add(a));
    for (const rotulo of r.rotulos) {
      if (rotulo.largura * rotulo.altura > 120_000_000) throw new Error("O ZPL pede uma etiqueta grande demais para converter (confira o ^PW e o ^LL).");
      rotulos.push({ rotulo, arquivo: e.nome, dpmm });
    }
  }
  if (!rotulos.length) throw new Error("Não encontrei nenhuma etiqueta nesse ZPL. Confira se o texto começa com ^XA e termina com ^XZ.");

  const totalCopias = rotulos.reduce((a, r) => a + (opc.repetir ? r.rotulo.copias : 1), 0);
  if (totalCopias > LIMITE_ETIQUETAS) {
    throw new Error(`São ${totalCopias} etiquetas; o limite é ${LIMITE_ETIQUETAS} por PDF. Separe em arquivos menores.`);
  }

  const imagens: ImagemPdf[] = [];
  const sequencia: number[] = [];
  const previas: Previa[] = [];
  let feitas = 0;
  for (let k = 0; k < rotulos.length; k++) {
    const { rotulo, arquivo, dpmm } = rotulos[k];
    let escala = dpmm <= 8 ? 2 : 1;
    while (escala > 1 && rotulo.largura * rotulo.altura * escala * escala > 26_000_000) escala--;
    let larguraMm = rotulo.largura / dpmm;
    let alturaMm = rotulo.altura / dpmm;
    // etiqueta deitada (mais larga que alta): gira 90° para o sentido horário e fica em pé na página
    const larga = larguraMm > alturaMm * 1.1;
    const deitada = !opc.semGirar && (opc.girar === true || larga);
    const noTopo = opc.semGirar === true && larga;
    if (deitada) {
      [larguraMm, alturaMm] = [alturaMm, larguraMm];
    }
    if (opc.formato === "100x150" && !deitada && !noTopo && !ehTamanhoPadrao(larguraMm, alturaMm)) {
      avisos.add(
        `Uma etiqueta mede ${mm(larguraMm)} × ${mm(alturaMm)} mm, e não 100 × 150 mm. No PDF ela ficou do tamanho dela. ` +
          `Se a medida estiver errada, mude a resolução em "Opções avançadas".`,
      );
    }
    if (opc.formato === "a4") {
      const esc = escalaNaFolha(larguraMm, alturaMm);
      if (esc < 0.9) {
        avisos.add(`Uma etiqueta mede ${mm(larguraMm)} × ${mm(alturaMm)} mm e foi reduzida para ${Math.round(esc * 100)}% para caber numa das 4 partes da folha A4.`);
      }
    }
    let canvas = desenharRotulo(rotulo, escala);
    if (deitada) {
      const girado = document.createElement("canvas");
      girado.width = canvas.height;
      girado.height = canvas.width;
      const g = girado.getContext("2d");
      if (!g) throw new Error("Seu navegador não conseguiu girar a etiqueta.");
      g.translate(girado.width, 0);
      g.rotate(Math.PI / 2);
      g.drawImage(canvas, 0, 0);
      canvas = girado;
    }
    const cinza = canvasParaCinza(canvas);
    const comp = await comprimirCinza(cinza);
    imagens.push({
      largura: canvas.width,
      altura: canvas.height,
      filtro: comp.filtro,
      dados: comp.dados,
      larguraMm,
      alturaMm,
      encaixar: deitada,
      noTopo,
    });
    const vezes = opc.repetir ? rotulo.copias : 1;
    for (let v = 0; v < vezes; v++) sequencia.push(k);
    previas.push({
      url: await miniatura(canvas, 480),
      larguraMm,
      alturaMm,
      copias: vezes,
      arquivo,
    });
    feitas++;
    progresso?.(feitas, rotulos.length);
    await respirar();
  }

  const pdf = montarPdf(imagens, sequencia, opc.formato);
  const paginas = opc.formato === "a4" ? Math.ceil(sequencia.length / 4) : sequencia.length;
  return { pdf, paginas, etiquetas: sequencia.length, previas, avisos: Array.from(avisos) };
}
