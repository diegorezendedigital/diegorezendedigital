// Desenha uma etiqueta (lista de figuras do interpretador) em um canvas, em preto e branco.
// Tudo aqui roda no navegador.

import type { Bloco, Op, OpBarras, OpBitmap, OpCaixa, OpDiag, OpElipse, OpMatriz, OpTexto, Orient, Rotulo } from "./interpretador";

type Ctx = CanvasRenderingContext2D;

const PILHA_SANS = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
const PILHA_MONO = 'Consolas, Menlo, "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace';
const FONTES_BITMAP = "ABCDEFGH";

/** Escolhe a cor de preenchimento; no modo reverso, inverte o que já está embaixo. */
function cor(ctx: Ctx, reverso: boolean, claro = false) {
  if (reverso) {
    ctx.globalCompositeOperation = "difference";
    ctx.fillStyle = "#ffffff";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = claro ? "#ffffff" : "#000000";
  }
}

/**
 * Leva a origem do desenho para o ponto da figura, já girada.
 * Em ^FO (base falso) o canto de cima à esquerda da figura girada fica em (x, y);
 * em ^FT (base verdadeiro) o ponto (x, y) é a linha de base, em `vBase` abaixo do topo da figura.
 */
function posicionar(ctx: Ctx, x: number, y: number, orient: Orient, base: boolean, w: number, h: number, vBase: number) {
  if (base) {
    ctx.translate(x, y);
    if (orient === "R") ctx.rotate(Math.PI / 2);
    else if (orient === "I") ctx.rotate(Math.PI);
    else if (orient === "B") ctx.rotate(-Math.PI / 2);
    ctx.translate(0, -vBase);
    return;
  }
  if (orient === "N") ctx.translate(x, y);
  else if (orient === "R") {
    ctx.translate(x + h, y);
    ctx.rotate(Math.PI / 2);
  } else if (orient === "I") {
    ctx.translate(x + w, y + h);
    ctx.rotate(Math.PI);
  } else {
    ctx.translate(x, y + w);
    ctx.rotate(-Math.PI / 2);
  }
}

function caminhoArredondado(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function desenharCaixa(ctx: Ctx, op: OpCaixa) {
  cor(ctx, op.reverso, op.claro);
  const { x, y, w, h, esp } = op;
  const solido = esp * 2 >= Math.min(w, h);
  const r = op.arred > 0 ? (op.arred / 8) * (Math.min(w, h) / 2) : 0;
  if (solido) {
    if (r > 0) {
      ctx.beginPath();
      caminhoArredondado(ctx, x, y, w, h, r);
      ctx.fill();
    } else ctx.fillRect(x, y, w, h);
    return;
  }
  if (r > 0) {
    ctx.beginPath();
    caminhoArredondado(ctx, x, y, w, h, r);
    caminhoArredondado(ctx, x + esp, y + esp, w - 2 * esp, h - 2 * esp, Math.max(0, r - esp));
    ctx.fill("evenodd");
    return;
  }
  ctx.fillRect(x, y, w, esp);
  ctx.fillRect(x, y + h - esp, w, esp);
  ctx.fillRect(x, y + esp, esp, h - 2 * esp);
  ctx.fillRect(x + w - esp, y + esp, esp, h - 2 * esp);
}

function desenharElipse(ctx: Ctx, op: OpElipse) {
  cor(ctx, op.reverso, op.claro);
  const rx = op.w / 2;
  const ry = op.h / 2;
  const cx = op.x + rx;
  const cy = op.y + ry;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (op.esp * 2 < Math.min(op.w, op.h)) {
    ctx.moveTo(cx + rx - op.esp, cy);
    ctx.ellipse(cx, cy, rx - op.esp, ry - op.esp, 0, 0, Math.PI * 2);
    ctx.fill("evenodd");
  } else ctx.fill();
}

function desenharDiagonal(ctx: Ctx, op: OpDiag) {
  cor(ctx, op.reverso, op.claro);
  const { x, y, w, h, esp } = op;
  ctx.beginPath();
  if (op.direita) {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + esp, y + h);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - esp, y);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + esp, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - esp, y + h);
  }
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------- texto

interface FonteMedida {
  sx: number;
  vBase: number;
  passo: number;
}

function prepararFonte(ctx: Ctx, op: OpTexto): FonteMedida {
  let px: number;
  let alvo: number;
  if (FONTES_BITMAP.includes(op.fonte)) {
    px = op.alt * 0.82;
    ctx.font = `${px}px ${PILHA_MONO}`;
    alvo = op.larg;
  } else {
    px = op.alt * 0.95;
    ctx.font = `bold ${px}px ${PILHA_SANS}`;
    alvo = 0.5 * (op.larg || op.alt);
  }
  const natural = ctx.measureText("0").width || px * 0.55;
  const sx = Math.min(1.8, Math.max(0.4, alvo / natural));
  return { sx, vBase: op.alt * 0.8, passo: op.alt };
}

interface Linhas {
  linhas: string[];
  fim: boolean[];
}

/** Quebra o texto de um ^FB em linhas (\& força quebra). */
function quebrarLinhas(texto: string, bloco: Bloco, med: (s: string) => number): Linhas {
  const linhas: string[] = [];
  const fim: boolean[] = [];
  const paragrafos = texto.split("\\&");
  const limite = () => (bloco.largura > 0 ? bloco.largura - (linhas.length > 0 ? bloco.recuo : 0) : Infinity);
  for (const par of paragrafos) {
    const palavras = par.replace(/\\\\/g, "\\").split(" ");
    let atual = "";
    for (const pal of palavras) {
      const tentativa = atual ? atual + " " + pal : pal;
      if (med(tentativa) <= limite()) {
        atual = tentativa;
        continue;
      }
      if (atual) {
        linhas.push(atual);
        fim.push(false);
        atual = "";
      }
      let resto = pal;
      while (resto && med(resto) > limite()) {
        let k = resto.length;
        while (k > 1 && med(resto.slice(0, k)) > limite()) k--;
        linhas.push(resto.slice(0, k));
        fim.push(false);
        resto = resto.slice(k);
      }
      atual = resto;
    }
    linhas.push(atual);
    fim.push(true);
    if (linhas.length > bloco.maxLinhas + 50) break;
  }
  return { linhas: linhas.slice(0, bloco.maxLinhas), fim: fim.slice(0, bloco.maxLinhas) };
}

function desenharTexto(ctx: Ctx, op: OpTexto) {
  const f = prepararFonte(ctx, op);
  const med = (s: string) => ctx.measureText(s).width * f.sx;
  const bloco = op.bloco;
  let linhas: string[];
  let fim: boolean[];
  let w: number;
  let h: number;
  let pitch = f.passo;
  if (bloco) {
    const r = quebrarLinhas(op.texto, bloco, med);
    linhas = r.linhas;
    fim = r.fim;
    pitch = f.passo + bloco.espaco;
    w = bloco.largura > 0 ? bloco.largura : Math.max(0, ...linhas.map(med));
    h = (Math.max(1, linhas.length) - 1) * pitch + f.passo;
  } else {
    linhas = [op.texto];
    fim = [true];
    w = med(op.texto);
    h = f.passo;
  }
  cor(ctx, op.reverso);
  posicionar(ctx, op.x, op.y, op.orient, op.base, w, h, f.vBase);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha) continue;
    const recuo = bloco && i > 0 ? bloco.recuo : 0;
    const disp = (bloco && bloco.largura > 0 ? bloco.largura : w) - recuo;
    const lw = med(linha);
    const v = f.vBase + i * pitch;
    const just = bloco ? bloco.just : "L";
    let x0 = recuo;
    if (just === "C") x0 += (disp - lw) / 2;
    else if (just === "R") x0 += disp - lw;
    if (just === "J" && !fim[i] && linha.includes(" ")) {
      const palavras = linha.split(" ");
      const soma = palavras.reduce((a, p) => a + med(p), 0);
      const espaco = (disp - soma) / (palavras.length - 1);
      let px = recuo;
      for (const p of palavras) {
        ctx.save();
        ctx.translate(px, v);
        ctx.scale(f.sx, 1);
        ctx.fillText(p, 0, 0);
        ctx.restore();
        px += med(p) + espaco;
      }
      continue;
    }
    ctx.save();
    ctx.translate(x0, v);
    ctx.scale(f.sx, 1);
    ctx.fillText(linha, 0, 0);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- códigos

const ALTURA_TEXTO = 20;
const FOLGA_TEXTO = 4;

function desenharBarras(ctx: Ctx, op: OpBarras) {
  const { linear, modulo } = op;
  const largo = Math.max(modulo + 1, Math.round(op.razao * modulo));
  const larguras = linear.corridas.map((r) => (linear.largoEstreito ? (r >= 2 ? largo : modulo) : r * modulo));
  const total = larguras.reduce((a, b) => a + b, 0);
  const faixaTexto = op.interp ? ALTURA_TEXTO + FOLGA_TEXTO : 0;
  const topoBarras = op.acima ? faixaTexto : 0;
  const w = total;
  const h = op.altura + faixaTexto;
  cor(ctx, op.reverso);
  posicionar(ctx, op.x, op.y, op.orient, op.base, w, h, topoBarras + op.altura);
  let x = 0;
  for (let i = 0; i < larguras.length; i++) {
    if (i % 2 === 0) ctx.fillRect(x, topoBarras, larguras[i], op.altura);
    x += larguras[i];
  }
  if (op.interp && linear.texto) {
    ctx.font = `${ALTURA_TEXTO}px ${PILHA_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const v = op.acima ? ALTURA_TEXTO * 0.82 : op.altura + FOLGA_TEXTO + ALTURA_TEXTO * 0.82;
    ctx.fillText(linear.texto, w / 2, v);
  }
}

function desenharMatriz(ctx: Ctx, op: OpMatriz) {
  const lado = op.n * op.mag;
  cor(ctx, op.reverso);
  posicionar(ctx, op.x, op.y, op.orient, op.base, lado, lado, lado);
  for (let r = 0; r < op.n; r++) {
    let c = 0;
    while (c < op.n) {
      if (!op.mod[r * op.n + c]) {
        c++;
        continue;
      }
      let fim = c;
      while (fim < op.n && op.mod[r * op.n + fim]) fim++;
      ctx.fillRect(c * op.mag, r * op.mag, (fim - c) * op.mag, op.mag);
      c = fim;
    }
  }
}

function desenharBitmap(ctx: Ctx, op: OpBitmap) {
  const { largura, altura, bpl, dados } = op;
  if (largura <= 0 || altura <= 0) return;
  const tmp = document.createElement("canvas");
  tmp.width = largura;
  tmp.height = altura;
  const tctx = tmp.getContext("2d");
  if (!tctx) return;
  const img = tctx.createImageData(largura, altura);
  const d = img.data;
  const c = op.reverso ? 255 : 0;
  for (let y = 0; y < altura; y++) {
    const linha = y * bpl;
    for (let x = 0; x < largura; x++) {
      const byte = dados[linha + (x >> 3)];
      if (byte && (byte >> (7 - (x & 7))) & 1) {
        const i = (y * largura + x) * 4;
        d[i] = c;
        d[i + 1] = c;
        d[i + 2] = c;
        d[i + 3] = 255;
      }
    }
  }
  tctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = op.reverso ? "difference" : "source-over";
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, op.x, op.y, largura * op.mx, altura * op.my);
}

function desenharAviso(ctx: Ctx, op: Extract<Op, { t: "aviso" }>) {
  cor(ctx, false);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(op.x + 1.5, op.y + 1.5, op.w - 3, op.h - 3);
  ctx.setLineDash([]);
  ctx.font = `bold 16px ${PILHA_SANS}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillText(op.texto, op.x + 10, op.y + 32, op.w - 20);
  ctx.font = `14px ${PILHA_SANS}`;
  ctx.fillText("não suportado", op.x + 10, op.y + 54, op.w - 20);
}

function desenharOp(ctx: Ctx, op: Op) {
  switch (op.t) {
    case "caixa":
      return desenharCaixa(ctx, op);
    case "elipse":
      return desenharElipse(ctx, op);
    case "diag":
      return desenharDiagonal(ctx, op);
    case "texto":
      return desenharTexto(ctx, op);
    case "barras":
      return desenharBarras(ctx, op);
    case "matriz":
      return desenharMatriz(ctx, op);
    case "bitmap":
      return desenharBitmap(ctx, op);
    case "aviso":
      return desenharAviso(ctx, op);
  }
}

// ---------------------------------------------------------------- etiqueta inteira

/** Desenha a etiqueta num canvas novo (fundo branco). `escala` = pixels por ponto da impressora. */
export function desenharRotulo(rotulo: Rotulo, escala: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rotulo.largura * escala));
  canvas.height = Math.max(1, Math.round(rotulo.altura * escala));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Seu navegador não conseguiu criar a imagem da etiqueta.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(escala, escala);
  if (rotulo.girar180) {
    ctx.translate(rotulo.largura, rotulo.altura);
    ctx.rotate(Math.PI);
  }
  if (rotulo.espelhar) {
    ctx.translate(rotulo.largura, 0);
    ctx.scale(-1, 1);
  }
  for (const op of rotulo.ops) {
    ctx.save();
    try {
      desenharOp(ctx, op);
    } catch {
      // uma figura com problema não derruba a etiqueta
    }
    ctx.restore();
  }
  return canvas;
}

/** Converte o canvas em tons de cinza (1 byte por pixel). */
export function canvasParaCinza(canvas: HTMLCanvasElement): Uint8Array {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível ler a imagem da etiqueta.");
  const { width, height } = canvas;
  const d = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = d[i];
  return out;
}

/** Imagem pequena (PNG) para a pré-visualização. */
export function miniatura(canvas: HTMLCanvasElement, larguraMax: number): Promise<string> {
  const k = Math.min(1, larguraMax / canvas.width);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(canvas.width * k));
  c.height = Math.max(1, Math.round(canvas.height * k));
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.resolve("");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return new Promise((resolve) => {
    c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : ""), "image/png");
  });
}
