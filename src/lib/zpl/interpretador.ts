// Interpretador de ZPL: lê o texto da etiqueta e devolve uma lista de desenho (sem usar o navegador).
// Cada ^XA ... ^XZ vira um "rótulo" com as figuras já posicionadas, em pontos da impressora.

import { codificarCode128, codificarCode39, codificarEan13, codificarEan8, codificarItf, codificarUpcA, type Linear } from "./codigos";
import { inflar } from "./compactacao";
import { gerarQr, type NivelEcc } from "./qr";

export type Orient = "N" | "R" | "I" | "B";
export type Justif = "L" | "C" | "R" | "J";

export interface Bloco {
  largura: number;
  maxLinhas: number;
  espaco: number;
  just: Justif;
  recuo: number;
}

interface Base {
  /** ^FR (ou ^LRY): inverte as cores onde a figura cai sobre outra. */
  reverso: boolean;
}

export interface OpCaixa extends Base {
  t: "caixa";
  x: number;
  y: number;
  w: number;
  h: number;
  esp: number;
  claro: boolean;
  /** Arredondamento do ZPL, de 0 a 8. */
  arred: number;
}

export interface OpElipse extends Base {
  t: "elipse";
  x: number;
  y: number;
  w: number;
  h: number;
  esp: number;
  claro: boolean;
}

export interface OpDiag extends Base {
  t: "diag";
  x: number;
  y: number;
  w: number;
  h: number;
  esp: number;
  claro: boolean;
  /** true = "/" (inclinada para a direita). */
  direita: boolean;
}

export interface OpTexto extends Base {
  t: "texto";
  x: number;
  y: number;
  /** true quando a posição veio de ^FT (linha de base); false em ^FO (canto de cima). */
  base: boolean;
  orient: Orient;
  fonte: string;
  alt: number;
  larg: number;
  texto: string;
  bloco: Bloco | null;
}

export interface OpBarras extends Base {
  t: "barras";
  x: number;
  y: number;
  base: boolean;
  orient: Orient;
  linear: Linear;
  altura: number;
  modulo: number;
  razao: number;
  interp: boolean;
  acima: boolean;
}

export interface OpMatriz extends Base {
  t: "matriz";
  x: number;
  y: number;
  base: boolean;
  orient: Orient;
  n: number;
  /** 1 = escuro, linha a linha. */
  mod: Uint8Array;
  /** Pontos por módulo. */
  mag: number;
}

export interface OpBitmap extends Base {
  t: "bitmap";
  x: number;
  y: number;
  /** Largura em pontos (bytes por linha x 8). */
  largura: number;
  altura: number;
  bpl: number;
  /** Bits empacotados, 1 = ponto impresso. */
  dados: Uint8Array;
  mx: number;
  my: number;
}

/** Marca o lugar de algo que o conversor ainda não desenha. */
export interface OpAviso extends Base {
  t: "aviso";
  x: number;
  y: number;
  w: number;
  h: number;
  texto: string;
}

export type Op = OpCaixa | OpElipse | OpDiag | OpTexto | OpBarras | OpMatriz | OpBitmap | OpAviso;

export interface Rotulo {
  largura: number;
  altura: number;
  ops: Op[];
  copias: number;
  girar180: boolean;
  espelhar: boolean;
}

export interface ResultadoZpl {
  rotulos: Rotulo[];
  avisos: string[];
}

export interface OpcoesInterpretacao {
  /** Pontos por milímetro (8 = 203 dpi, 12 = 300 dpi, 24 = 600 dpi). */
  dpmm: number;
  /** Altura da etiqueta, em mm, quando o ZPL não traz ^LL (padrão: 152,4 mm, 6 polegadas). */
  alturaSemLLmm?: number;
}

// ---------------------------------------------------------------- leitura do texto

interface Comando {
  pref: "^" | "~";
  cod: string;
  arg: string;
}

function tokenizar(texto: string): Comando[] {
  const saida: Comando[] = [];
  let i = texto.search(/[\^~]/);
  while (i >= 0 && i < texto.length) {
    let j = i + 1;
    while (j < texto.length && texto[j] !== "^" && texto[j] !== "~") j++;
    const corpo = texto.slice(i + 1, j);
    const pref = texto[i] as "^" | "~";
    if (corpo.length) {
      if (pref === "^" && (corpo[0] === "A" || corpo[0] === "a")) saida.push({ pref, cod: "A", arg: corpo.slice(1) });
      else saida.push({ pref, cod: corpo.slice(0, 2).toUpperCase(), arg: corpo.slice(2) });
    }
    i = j;
  }
  return saida;
}

function inteiro(s: string | undefined, padrao: number): number {
  if (s === undefined) return padrao;
  const t = s.trim();
  if (t === "") return padrao;
  const v = parseFloat(t);
  return Number.isFinite(v) ? Math.round(v) : padrao;
}

function decimal(s: string | undefined, padrao: number): number {
  if (s === undefined) return padrao;
  const t = s.trim();
  if (t === "") return padrao;
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : padrao;
}

function orientacao(s: string | undefined, padrao: Orient): Orient {
  const c = (s || "").trim().toUpperCase();
  return c === "N" || c === "R" || c === "I" || c === "B" ? (c as Orient) : padrao;
}

function simNao(s: string | undefined, padrao: boolean): boolean {
  const c = (s || "").trim().toUpperCase();
  if (c === "Y") return true;
  if (c === "N") return false;
  return padrao;
}

// ---------------------------------------------------------------- texto e páginas de código

const CP850_ALTA =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";

function decodificarBytes(bytes: number[], ci: number): string {
  if (ci === 28) return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
  let s = "";
  for (const b of bytes) {
    if (b < 0x80) s += String.fromCharCode(b);
    else if (ci === 0 || ci === 13) s += CP850_ALTA[b - 0x80] || "?";
    else s += String.fromCharCode(b);
  }
  return s;
}

/** Aplica o ^FH (escapes _C3_A9) e tira as quebras de linha do arquivo. */
function decodificarTexto(bruto: string, indicador: string | null, ci: number): string {
  const s = bruto.replace(/[\r\n]/g, "");
  if (!indicador) return s;
  let saida = "";
  let bytes: number[] = [];
  const esvaziar = () => {
    if (bytes.length) {
      saida += decodificarBytes(bytes, ci);
      bytes = [];
    }
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === indicador && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) {
      bytes.push(parseInt(s.substr(i + 1, 2), 16));
      i += 2;
      continue;
    }
    esvaziar();
    saida += ch;
  }
  esvaziar();
  return saida;
}

// ---------------------------------------------------------------- gráficos (^GF e ~DG)

function nibblesParaBytes(n: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(n.length >> 1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (n[2 * i] << 4) | n[2 * i + 1];
  return bytes;
}

/** Lê os dados em hexadecimal do ZPL, com a compactação (G-Y, g-z, vírgula, ! e :). */
function decodificarHex(dados: string, bytesPorLinha: number, totalBytes: number): Uint8Array {
  const porLinha = bytesPorLinha * 2;
  const total = totalBytes * 2;
  const n = new Uint8Array(total);
  let pos = 0;
  let rep = 0;
  const linha = () => (porLinha > 0 ? pos % porLinha : 0);
  for (let i = 0; i < dados.length && pos < total; i++) {
    const ch = dados[i];
    if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") continue;
    if (ch >= "G" && ch <= "Y") {
      rep += ch.charCodeAt(0) - 70;
      continue;
    }
    if (ch >= "g" && ch <= "z") {
      rep += (ch.charCodeAt(0) - 102) * 20;
      continue;
    }
    if (ch === "," || ch === "!") {
      if (porLinha > 0) {
        const resto = porLinha - linha();
        const v = ch === "!" ? 15 : 0;
        for (let k = 0; k < resto && pos < total; k++) n[pos++] = v;
      }
      rep = 0;
      continue;
    }
    if (ch === ":") {
      if (porLinha > 0 && linha() === 0 && pos >= porLinha) {
        for (let k = 0; k < porLinha && pos < total; k++, pos++) n[pos] = n[pos - porLinha];
      }
      rep = 0;
      continue;
    }
    const v = parseInt(ch, 16);
    if (Number.isNaN(v)) {
      rep = 0;
      continue;
    }
    const vezes = rep > 0 ? rep : 1;
    for (let k = 0; k < vezes && pos < total; k++) n[pos++] = v;
    rep = 0;
  }
  return nibblesParaBytes(n);
}

function parecehex(b: Uint8Array): boolean {
  const n = Math.min(b.length, 4000);
  if (!n) return false;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    const ok =
      (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 122) || (c >= 71 && c <= 89) ||
      c === 44 || c === 33 || c === 58 || c === 10 || c === 13 || c === 32 || c === 9;
    if (!ok) return false;
  }
  return true;
}

function base64ParaBytes(s: string): Uint8Array {
  const limpo = s.replace(/[^A-Za-z0-9+/=]/g, "");
  const bin = atob(limpo);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Converte o campo de dados de um ^GFA ou ~DG nos bytes da imagem (1 bit por ponto). */
function dadosDoGrafico(bruto: string, bpl: number, total: number): Uint8Array {
  const t = bruto.replace(/\s+/g, "");
  const z64 = /^:Z64:([^:]*)(?::[0-9A-Fa-f]{4})?$/.exec(t);
  const b64 = /^:B64:([^:]*)(?::[0-9A-Fa-f]{4})?$/.exec(t);
  if (z64 || b64) {
    let bytes = base64ParaBytes((z64 || b64)![1]);
    if (z64) bytes = inflar(bytes);
    if (parecehex(bytes)) {
      let txt = "";
      for (let i = 0; i < bytes.length; i++) txt += String.fromCharCode(bytes[i]);
      return decodificarHex(txt, bpl, total);
    }
    const out = new Uint8Array(total);
    out.set(bytes.subarray(0, total));
    return out;
  }
  return decodificarHex(t, bpl, total);
}

// ---------------------------------------------------------------- estado

const FONTES_BITMAP: Record<string, [number, number]> = {
  A: [9, 5],
  B: [11, 7],
  C: [18, 10],
  D: [18, 10],
  E: [28, 15],
  F: [26, 13],
  G: [60, 40],
  H: [21, 13],
};

const NAO_SUPORTADOS: Record<string, string> = {
  B0: "Aztec",
  B1: "Code 11",
  B4: "Code 49",
  B5: "Planet",
  B7: "PDF417",
  B9: "UPC-E",
  BA: "Code 93",
  BB: "CodaBlock",
  BD: "MaxiCode",
  BF: "MicroPDF417",
  BI: "Industrial 2 of 5",
  BJ: "Standard 2 of 5",
  BK: "Codabar",
  BL: "LOGMARS",
  BM: "MSI",
  BO: "Aztec",
  BP: "Plessey",
  BR: "GS1 DataBar",
  BS: "UPC/EAN extensão",
  BT: "TLC39",
  BX: "Data Matrix",
  BZ: "Postnet",
};

interface Grafico {
  bpl: number;
  altura: number;
  dados: Uint8Array;
}

interface Estado {
  dpmm: number;
  pw: number | null;
  ll: number | null;
  lhx: number;
  lhy: number;
  lt: number;
  ls: number;
  lr: boolean;
  cfFonte: string;
  cfAlt: number;
  cfLarg: number;
  byModulo: number;
  byRazao: number;
  byAltura: number;
  fw: Orient;
  ci: number;
  girar180: boolean;
  espelhar: boolean;
  graficos: Map<string, Grafico>;
}

interface FonteA {
  fonte: string;
  orient: string;
  alt: number | null;
  larg: number | null;
}

interface CodigoSpec {
  cod: string;
  params: string[];
}

interface GraficoSpec {
  cod: string;
  params: string[];
  /** Dados do ^GF ou nome do ^XG. */
  dados: string;
}

interface Campo {
  x: number;
  y: number;
  base: boolean;
  fonte: FonteA | null;
  bloco: Bloco | null;
  reverso: boolean;
  hex: string | null;
  dados: string | null;
  codigo: CodigoSpec | null;
  grafico: GraficoSpec | null;
}

function campoVazio(): Campo {
  return { x: 0, y: 0, base: false, fonte: null, bloco: null, reverso: false, hex: null, dados: null, codigo: null, grafico: null };
}

function chaveGrafico(nome: string): string {
  let n = nome.trim().toUpperCase();
  n = n.replace(/^[A-Z]:/, "");
  if (!/\.[A-Z0-9]+$/.test(n)) n += ".GRF";
  return n;
}

export function interpretarZpl(texto: string, opc: OpcoesInterpretacao): ResultadoZpl {
  const dpmm = opc.dpmm > 0 ? opc.dpmm : 8;
  const est: Estado = {
    dpmm,
    pw: null,
    ll: null,
    lhx: 0,
    lhy: 0,
    lt: 0,
    ls: 0,
    lr: false,
    cfFonte: "A",
    cfAlt: 9,
    cfLarg: 5,
    byModulo: 2,
    byRazao: 3,
    byAltura: 10,
    fw: "N",
    ci: 0,
    girar180: false,
    espelhar: false,
    graficos: new Map(),
  };
  const avisos = new Set<string>();
  const rotulos: Rotulo[] = [];
  let ops: Op[] = [];
  let copias = 1;
  let campo = campoVazio();
  let temCampo = false;

  const novoRotulo = () => {
    ops = [];
    copias = 1;
    campo = campoVazio();
    temCampo = false;
  };

  const resolverFonte = (): { fonte: string; orient: Orient; alt: number; larg: number } => {
    const f = campo.fonte;
    let fonte = f && f.fonte ? f.fonte.toUpperCase() : est.cfFonte;
    if (fonte === "@" || fonte === "") fonte = "0";
    const base = FONTES_BITMAP[fonte];
    let alt = f && f.alt && f.alt > 0 ? f.alt : 0;
    let larg = f && f.larg && f.larg > 0 ? f.larg : 0;
    if (!alt && !larg) {
      alt = est.cfAlt;
      larg = est.cfLarg;
    } else if (!alt) alt = larg;
    if (!larg) {
      larg = base && base[0] > 0 ? Math.max(1, Math.round((alt * base[1]) / base[0])) : alt;
    }
    return { fonte, orient: orientacao(f ? f.orient : "", est.fw), alt, larg };
  };

  const posX = () => est.lhx + campo.x - est.ls;
  const posY = () => est.lhy + campo.y + est.lt;

  const fecharCampo = () => {
    if (!temCampo) return;
    const c = campo;
    const reverso = c.reverso || est.lr;
    const x = posX();
    const y = posY();
    if (c.grafico) {
      const g = c.grafico;
      const p = g.params;
      if (g.cod === "GB") {
        let esp = Math.max(1, inteiro(p[2], 1));
        let w = inteiro(p[0], 0);
        let h = inteiro(p[1], 0);
        if (w <= 0) w = esp;
        if (h <= 0) h = esp;
        esp = Math.min(esp, Math.max(w, h));
        ops.push({ t: "caixa", x, y, w, h, esp, claro: (p[3] || "B").trim().toUpperCase() === "W", arred: Math.min(8, Math.max(0, inteiro(p[4], 0))), reverso });
      } else if (g.cod === "GC") {
        const d = Math.max(1, inteiro(p[0], 3));
        ops.push({ t: "elipse", x, y, w: d, h: d, esp: Math.max(1, inteiro(p[1], 1)), claro: (p[2] || "B").trim().toUpperCase() === "W", reverso });
      } else if (g.cod === "GE") {
        const esp = Math.max(1, inteiro(p[2], 1));
        const w = Math.max(1, inteiro(p[0], esp));
        const h = Math.max(1, inteiro(p[1], esp));
        ops.push({ t: "elipse", x, y, w, h, esp, claro: (p[3] || "B").trim().toUpperCase() === "W", reverso });
      } else if (g.cod === "GD") {
        const esp = Math.max(1, inteiro(p[2], 1));
        const w = Math.max(1, inteiro(p[0], esp));
        const h = Math.max(1, inteiro(p[1], esp));
        const o = (p[4] || "R").trim().toUpperCase();
        ops.push({ t: "diag", x, y, w, h, esp, claro: (p[3] || "B").trim().toUpperCase() === "W", direita: o !== "L" && o !== "\\", reverso });
      } else if (g.cod === "GF") {
        const forma = (p[0] || "A").trim().toUpperCase();
        const total = inteiro(p[2], 0) || inteiro(p[1], 0);
        const bpl = inteiro(p[3], 0);
        if (forma !== "A") {
          avisos.add("Uma imagem em formato binário (^GF" + forma + ") não pôde ser lida; use a etiqueta em ASCII/hexadecimal.");
        } else if (bpl > 0 && total > 0 && total < 16_000_000) {
          try {
            const dados = dadosDoGrafico(g.dados, bpl, total);
            ops.push({ t: "bitmap", x, y, largura: bpl * 8, altura: Math.floor(total / bpl), bpl, dados, mx: 1, my: 1, reverso });
          } catch {
            avisos.add("Não foi possível ler uma das imagens (^GF) da etiqueta.");
          }
        }
      } else if (g.cod === "XG") {
        const gr = est.graficos.get(chaveGrafico(g.dados));
        if (gr) {
          ops.push({ t: "bitmap", x, y, largura: gr.bpl * 8, altura: gr.altura, bpl: gr.bpl, dados: gr.dados, mx: Math.max(1, inteiro(p[0], 1)), my: Math.max(1, inteiro(p[1], 1)), reverso });
        } else {
          avisos.add("A etiqueta usa uma imagem guardada na impressora (" + g.dados.trim() + ") que não veio no arquivo.");
        }
      }
    } else if (c.codigo && c.dados !== null) {
      fecharCodigo(c, x, y, reverso);
    } else if (c.dados !== null) {
      const texto = decodificarTexto(c.dados, c.hex, est.ci);
      if (texto.length) {
        const f = resolverFonte();
        ops.push({ t: "texto", x, y, base: c.base, orient: f.orient, fonte: f.fonte, alt: f.alt, larg: f.larg, texto, bloco: c.bloco, reverso });
      }
    }
    campo = campoVazio();
    temCampo = false;
  };

  const fecharCodigo = (c: Campo, x: number, y: number, reverso: boolean) => {
    const spec = c.codigo as CodigoSpec;
    const p = spec.params;
    const bruto = decodificarTexto(c.dados || "", c.hex, est.ci);
    const orient = orientacao(p[0], est.fw);
    const aviso = (nome: string) => {
      avisos.add("A etiqueta tem um código " + nome + ", que ainda não é desenhado: o lugar dele ficou marcado.");
      ops.push({ t: "aviso", x, y, w: 160, h: 160, texto: nome, reverso: false });
    };
    const barras = (linear: Linear, altura: number, interp: boolean, acima: boolean) => {
      ops.push({ t: "barras", x, y, base: c.base, orient, linear, altura, modulo: Math.max(1, est.byModulo), razao: est.byRazao, interp, acima, reverso });
    };
    try {
      if (spec.cod === "BC") {
        if (!bruto.length) return;
        const modo = (p[5] || "N").trim().toUpperCase();
        const linear = codificarCode128(bruto, modo === "A");
        barras(linear, inteiro(p[1], est.byAltura), simNao(p[2], true), simNao(p[3], false));
      } else if (spec.cod === "B3") {
        if (!bruto.length) return;
        barras(codificarCode39(bruto, simNao(p[1], false)), inteiro(p[2], est.byAltura), simNao(p[3], true), simNao(p[4], false));
      } else if (spec.cod === "B2") {
        if (!bruto.length) return;
        barras(codificarItf(bruto, simNao(p[4], false)), inteiro(p[1], est.byAltura), simNao(p[2], true), simNao(p[3], false));
      } else if (spec.cod === "BE") {
        if (!bruto.length) return;
        barras(codificarEan13(bruto), inteiro(p[1], est.byAltura), simNao(p[2], true), simNao(p[3], false));
      } else if (spec.cod === "BU") {
        if (!bruto.length) return;
        barras(codificarUpcA(bruto), inteiro(p[1], est.byAltura), simNao(p[2], true), simNao(p[3], false));
      } else if (spec.cod === "B8") {
        if (!bruto.length) return;
        barras(codificarEan8(bruto), inteiro(p[1], est.byAltura), simNao(p[2], true), simNao(p[3], false));
      } else if (spec.cod === "BQ") {
        let ecc: NivelEcc = "Q";
        const pe = (p[3] || "").trim().toUpperCase();
        if (pe === "H" || pe === "Q" || pe === "M" || pe === "L") ecc = pe;
        let dados = bruto;
        const m = /^([HQML])([AM]),/.exec(dados);
        if (m) {
          ecc = m[1] as NivelEcc;
          dados = dados.slice(3);
          if (m[2] === "M") {
            const b = /^B(\d{4})/.exec(dados);
            if (b) dados = dados.slice(5);
            else if (/^[NAK]/.test(dados)) dados = dados.slice(1);
          }
        }
        if (!dados.length) return;
        const padrao = Math.max(1, Math.round(est.dpmm / 4));
        const mag = Math.min(10, Math.max(1, inteiro(p[2], padrao) || padrao));
        const masc = inteiro(p[4], -1);
        const q = gerarQr(dados, ecc, masc >= 0 && masc <= 7 ? { mascara: masc } : {});
        ops.push({ t: "matriz", x, y, base: c.base, orient, n: q.tamanho, mod: q.modulos, mag, reverso });
      } else if (NAO_SUPORTADOS[spec.cod]) {
        aviso(NAO_SUPORTADOS[spec.cod]);
      }
    } catch (e) {
      avisos.add("Um código de barras da etiqueta não pôde ser gerado: " + (e instanceof Error ? e.message : "dados inválidos") + ".");
    }
  };

  const finalizarRotulo = () => {
    fecharCampo();
    if (ops.length) {
      const largura = est.pw && est.pw > 0 ? est.pw : Math.round(101.6 * dpmm);
      const altura = est.ll && est.ll > 0 ? est.ll : Math.round((opc.alturaSemLLmm && opc.alturaSemLLmm > 0 ? opc.alturaSemLLmm : 152.4) * dpmm);
      rotulos.push({ largura, altura, ops, copias, girar180: est.girar180, espelhar: est.espelhar });
    }
    ops = [];
    copias = 1;
  };

  for (const cmd of tokenizar(texto)) {
    const p = cmd.arg.split(",");
    if (cmd.pref === "~") {
      if (cmd.cod === "DY") avisos.add("A etiqueta traz um arquivo embutido (~DY, como imagem PNG ou fonte), que ainda não é lido.");
      if (cmd.cod === "DG") {
        // ~DGd:o.x,t,w,dados
        const nome = p[0] || "";
        const total = inteiro(p[1], 0);
        const bpl = inteiro(p[2], 0);
        const dados = p.slice(3).join(",");
        if (bpl > 0 && total > 0 && total < 16_000_000) {
          try {
            est.graficos.set(chaveGrafico(nome), { bpl, altura: Math.floor(total / bpl), dados: dadosDoGrafico(dados, bpl, total) });
          } catch {
            avisos.add("Não foi possível ler uma das imagens (~DG) da etiqueta.");
          }
        }
      }
      continue;
    }
    switch (cmd.cod) {
      case "XA":
        finalizarRotulo();
        novoRotulo();
        break;
      case "XZ":
        finalizarRotulo();
        break;
      case "FS":
        fecharCampo();
        break;
      case "FO":
      case "FT": {
        if (campo.dados !== null || campo.grafico || campo.codigo) fecharCampo();
        temCampo = true;
        campo.base = cmd.cod === "FT";
        campo.x = inteiro(p[0], campo.x);
        campo.y = inteiro(p[1], campo.y);
        break;
      }
      case "A": {
        let resto = cmd.arg;
        let fonte = "";
        if (resto && resto[0] !== ",") {
          fonte = resto[0];
          resto = resto.slice(1);
        }
        let orient = "";
        if (resto && /^[NRIBnrib]/.test(resto[0])) {
          orient = resto[0];
          resto = resto.slice(1);
        }
        const ps = resto.split(",");
        const alt = inteiro(ps[1], 0);
        const larg = inteiro(ps[2], 0);
        campo.fonte = { fonte, orient, alt: alt > 0 ? alt : null, larg: larg > 0 ? larg : null };
        temCampo = true;
        break;
      }
      case "CF": {
        const f = (p[0] || "").trim();
        if (f) est.cfFonte = f[0].toUpperCase();
        const h = inteiro(p[1], 0);
        const w = inteiro(p[2], 0);
        if (h > 0) {
          est.cfAlt = h;
          est.cfLarg = w > 0 ? w : 0;
        }
        if (est.cfLarg <= 0) {
          const b = FONTES_BITMAP[est.cfFonte];
          est.cfLarg = b ? Math.max(1, Math.round((est.cfAlt * b[1]) / b[0])) : est.cfAlt;
        }
        break;
      }
      case "FD":
      case "FV":
        campo.dados = (campo.dados || "") + cmd.arg;
        temCampo = true;
        break;
      case "FH": {
        const c = cmd.arg.trim();
        campo.hex = c ? c[0] : "_";
        break;
      }
      case "FR":
        campo.reverso = true;
        break;
      case "FB": {
        const j = (p[3] || "L").trim().toUpperCase();
        campo.bloco = {
          largura: Math.max(0, inteiro(p[0], 0)),
          maxLinhas: Math.max(1, inteiro(p[1], 1)),
          espaco: inteiro(p[2], 0),
          just: j === "C" || j === "R" || j === "J" ? (j as Justif) : "L",
          recuo: inteiro(p[4], 0),
        };
        break;
      }
      case "FW":
        est.fw = orientacao(p[0], "N");
        break;
      case "GB":
      case "GC":
      case "GE":
      case "GD":
        campo.grafico = { cod: cmd.cod, params: p, dados: "" };
        temCampo = true;
        break;
      case "GF": {
        // ^GFa,b,c,d,dados  (os dados podem ter vírgulas da compactação)
        const dados = p.slice(4).join(",");
        campo.grafico = { cod: "GF", params: p, dados };
        temCampo = true;
        break;
      }
      case "XG": {
        // ^XGd:o.x,mx,my
        campo.grafico = { cod: "XG", params: [p[1] || "1", p[2] || "1"], dados: p[0] || "" };
        temCampo = true;
        break;
      }
      case "BY":
        est.byModulo = Math.min(10, Math.max(1, inteiro(p[0], est.byModulo)));
        est.byRazao = Math.min(3, Math.max(2, decimal(p[1], est.byRazao)));
        est.byAltura = Math.max(1, inteiro(p[2], est.byAltura));
        break;
      case "PW":
        est.pw = inteiro(p[0], 0) || null;
        break;
      case "LL":
        est.ll = inteiro(p[0], 0) || null;
        break;
      case "LH":
        est.lhx = inteiro(p[0], 0);
        est.lhy = inteiro(p[1], 0);
        break;
      case "LT":
        est.lt = inteiro(p[0], 0);
        break;
      case "LS":
        est.ls = inteiro(p[0], 0);
        break;
      case "LR":
        est.lr = simNao(p[0], false);
        break;
      case "CI":
        est.ci = inteiro(p[0], 0);
        break;
      case "PO":
        est.girar180 = (p[0] || "N").trim().toUpperCase() === "I";
        break;
      case "PM":
        est.espelhar = simNao(p[0], false);
        break;
      case "PQ":
        copias = Math.max(1, Math.min(9999, inteiro(p[0], 1)));
        break;
      case "MU":
        if ((p[0] || "D").trim().toUpperCase() !== "D") avisos.add("A etiqueta usa medidas em polegadas ou milímetros (^MU), que ainda não são convertidas.");
        break;
      case "IM":
      case "IL":
        avisos.add("A etiqueta usa uma imagem guardada na impressora (" + cmd.cod + "), que não veio no arquivo.");
        break;
      default: {
        if (cmd.cod[0] === "B" && cmd.cod.length === 2) {
          campo.codigo = { cod: cmd.cod, params: p };
          temCampo = true;
        }
        // os demais comandos (configuração da impressora, comentários) não mudam o desenho
      }
    }
  }
  finalizarRotulo();
  return { rotulos, avisos: Array.from(avisos) };
}
