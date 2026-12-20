// Gerador de QR Code (modelo 2, versões 1 a 40), sem dependências.
// Usado pelo conversor de etiquetas ZPL (comando ^BQ).

export type NivelEcc = "L" | "M" | "Q" | "H";

export interface MatrizQr {
  /** Lado da matriz, em módulos. */
  tamanho: number;
  /** tamanho × tamanho valores (1 = módulo escuro), linha por linha. */
  modulos: Uint8Array;
  versao: number;
  mascara: number;
}

// Códigos de correção por bloco e quantidade de blocos, por versão (índice 0 não é usado).
const ECC_POR_BLOCO: Record<NivelEcc, number[]> = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const NUM_BLOCOS: Record<NivelEcc, number[]> = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};
const BITS_FORMATO: Record<NivelEcc, number> = { L: 1, M: 0, Q: 3, H: 2 };

const CARACTERES_ALFA = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

/** Módulos de dados (antes da correção de erro) de uma versão. */
function modulosBrutos(versao: number): number {
  const lado = versao * 4 + 17;
  let r = lado * lado;
  r -= 8 * 8 * 3; // três marcadores de posição com separadores
  r -= 15 * 2 + 1; // informações de formato
  r -= (lado - 16) * 2; // linhas de sincronismo
  if (versao >= 2) {
    const n = Math.floor(versao / 7) + 2;
    r -= (n - 1) * (n - 1) * 25;
    r -= (n - 2) * 2 * 20;
    if (versao >= 7) r -= 6 * 3 * 2;
  }
  return r;
}

function palavrasDeDados(versao: number, ecc: NivelEcc): number {
  return Math.floor(modulosBrutos(versao) / 8) - ECC_POR_BLOCO[ecc][versao] * NUM_BLOCOS[ecc][versao];
}

function posicoesAlinhamento(versao: number): number[] {
  if (versao === 1) return [];
  const n = Math.floor(versao / 7) + 2;
  const lado = versao * 4 + 17;
  const passo = versao === 32 ? 26 : Math.ceil((versao * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let pos = lado - 7; r.length < n; pos -= passo) r.splice(1, 0, pos);
  return r;
}

// ---- Aritmética de Reed-Solomon (campo GF(256), polinômio 0x11D)
function multiplicar(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function divisorRs(grau: number): number[] {
  const r: number[] = [];
  for (let i = 0; i < grau - 1; i++) r.push(0);
  r.push(1);
  let raiz = 1;
  for (let i = 0; i < grau; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = multiplicar(r[j], raiz);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    raiz = multiplicar(raiz, 0x02);
  }
  return r;
}

function restoRs(dados: number[], divisor: number[]): number[] {
  const r = divisor.map(() => 0);
  for (const b of dados) {
    const fator = b ^ (r.shift() as number);
    r.push(0);
    divisor.forEach((coef, i) => {
      r[i] ^= multiplicar(coef, fator);
    });
  }
  return r;
}

// ---- Segmentos de dados
function bitsDeContagem(modo: "num" | "alfa" | "byte", versao: number): number {
  const faixa = versao <= 9 ? 0 : versao <= 26 ? 1 : 2;
  return { num: [10, 12, 14], alfa: [9, 11, 13], byte: [8, 16, 16] }[modo][faixa];
}

function utf8(texto: string): number[] {
  const out: number[] = [];
  for (const ch of texto) {
    const c = ch.codePointAt(0) as number;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

type Modo = "num" | "alfa" | "byte";

function escolherModo(texto: string): Modo {
  if (/^[0-9]+$/.test(texto)) return "num";
  let alfa = texto.length > 0;
  for (const ch of texto) if (CARACTERES_ALFA.indexOf(ch) < 0) { alfa = false; break; }
  return alfa ? "alfa" : "byte";
}

function acrescentar(bits: number[], valor: number, qtd: number) {
  for (let i = qtd - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
}

function montarBits(modo: Modo, texto: string, bytes: number[], versao: number): number[] {
  const bits: number[] = [];
  if (modo === "num") {
    acrescentar(bits, 1, 4);
    acrescentar(bits, texto.length, bitsDeContagem("num", versao));
    for (let i = 0; i < texto.length; ) {
      const n = Math.min(3, texto.length - i);
      acrescentar(bits, parseInt(texto.substr(i, n), 10), n * 3 + 1);
      i += n;
    }
  } else if (modo === "alfa") {
    acrescentar(bits, 2, 4);
    acrescentar(bits, texto.length, bitsDeContagem("alfa", versao));
    let i = 0;
    for (; i + 2 <= texto.length; i += 2) {
      acrescentar(bits, CARACTERES_ALFA.indexOf(texto[i]) * 45 + CARACTERES_ALFA.indexOf(texto[i + 1]), 11);
    }
    if (i < texto.length) acrescentar(bits, CARACTERES_ALFA.indexOf(texto[i]), 6);
  } else {
    acrescentar(bits, 4, 4);
    acrescentar(bits, bytes.length, bitsDeContagem("byte", versao));
    for (const b of bytes) acrescentar(bits, b, 8);
  }
  return bits;
}

// ---- Matriz
class Construtor {
  lado: number;
  m: number[][];
  fun: boolean[][];

  constructor(public versao: number, public ecc: NivelEcc, dados: number[], mascara: number) {
    this.lado = versao * 4 + 17;
    this.m = [];
    this.fun = [];
    for (let i = 0; i < this.lado; i++) {
      this.m.push(new Array(this.lado).fill(0));
      this.fun.push(new Array(this.lado).fill(false));
    }
    this.desenharFuncoes();
    this.desenharPalavras(this.intercalar(dados));
    if (mascara < 0) {
      let menor = Infinity;
      for (let i = 0; i < 8; i++) {
        this.aplicarMascara(i);
        this.desenharFormato(i);
        const p = this.penalidade();
        if (p < menor) {
          mascara = i;
          menor = p;
        }
        this.aplicarMascara(i); // desfaz (XOR)
      }
    }
    this.mascara = mascara;
    this.aplicarMascara(mascara);
    this.desenharFormato(mascara);
  }

  mascara = 0;

  private set(x: number, y: number, escuro: boolean) {
    this.m[y][x] = escuro ? 1 : 0;
    this.fun[y][x] = true;
  }

  private desenharFuncoes() {
    const n = this.lado;
    for (let i = 0; i < n; i++) {
      this.set(6, i, i % 2 === 0);
      this.set(i, 6, i % 2 === 0);
    }
    this.marcador(3, 3);
    this.marcador(n - 4, 3);
    this.marcador(3, n - 4);
    const pos = posicoesAlinhamento(this.versao);
    const q = pos.length;
    for (let i = 0; i < q; i++) {
      for (let j = 0; j < q; j++) {
        if (!((i === 0 && j === 0) || (i === 0 && j === q - 1) || (i === q - 1 && j === 0))) this.alinhamento(pos[i], pos[j]);
      }
    }
    this.desenharFormato(0);
    this.desenharVersao();
  }

  private marcador(x: number, y: number) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < this.lado && yy >= 0 && yy < this.lado) this.set(xx, yy, d !== 2 && d !== 4);
      }
    }
  }

  private alinhamento(x: number, y: number) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  private desenharFormato(mascara: number) {
    const dados = (BITS_FORMATO[this.ecc] << 3) | mascara;
    let r = dados;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((dados << 10) | r) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) !== 0;
    const n = this.lado;
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(i));
    this.set(8, 7, bit(6));
    this.set(8, 8, bit(7));
    this.set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(i));
    this.set(8, n - 8, true);
  }

  private desenharVersao() {
    if (this.versao < 7) return;
    let r = this.versao;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const bits = (this.versao << 12) | r;
    for (let i = 0; i < 18; i++) {
      const cor = ((bits >>> i) & 1) !== 0;
      const a = this.lado - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.set(a, b, cor);
      this.set(b, a, cor);
    }
  }

  private intercalar(dados: number[]): number[] {
    const v = this.versao;
    const nBlocos = NUM_BLOCOS[this.ecc][v];
    const eccLen = ECC_POR_BLOCO[this.ecc][v];
    const brutas = Math.floor(modulosBrutos(v) / 8);
    const curtos = nBlocos - (brutas % nBlocos);
    const lenCurto = Math.floor(brutas / nBlocos);
    const blocos: number[][] = [];
    const div = divisorRs(eccLen);
    for (let i = 0, k = 0; i < nBlocos; i++) {
      const dat = dados.slice(k, k + lenCurto - eccLen + (i < curtos ? 0 : 1));
      k += dat.length;
      const ec = restoRs(dat, div);
      if (i < curtos) dat.push(0);
      blocos.push(dat.concat(ec));
    }
    const r: number[] = [];
    for (let i = 0; i < blocos[0].length; i++) {
      blocos.forEach((bloco, j) => {
        if (i !== lenCurto - eccLen || j >= curtos) r.push(bloco[i]);
      });
    }
    return r;
  }

  private desenharPalavras(dados: number[]) {
    const n = this.lado;
    let i = 0;
    for (let dir = n - 1; dir >= 1; dir -= 2) {
      if (dir === 6) dir = 5;
      for (let vert = 0; vert < n; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = dir - j;
          const subindo = ((dir + 1) & 2) === 0;
          const y = subindo ? n - 1 - vert : vert;
          if (!this.fun[y][x] && i < dados.length * 8) {
            this.m[y][x] = (dados[i >>> 3] >>> (7 - (i & 7))) & 1;
            i++;
          }
        }
      }
    }
  }

  private aplicarMascara(mascara: number) {
    for (let y = 0; y < this.lado; y++) {
      for (let x = 0; x < this.lado; x++) {
        let inverte = false;
        switch (mascara) {
          case 0: inverte = (x + y) % 2 === 0; break;
          case 1: inverte = y % 2 === 0; break;
          case 2: inverte = x % 3 === 0; break;
          case 3: inverte = (x + y) % 3 === 0; break;
          case 4: inverte = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inverte = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: inverte = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: inverte = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        if (!this.fun[y][x] && inverte) this.m[y][x] ^= 1;
      }
    }
  }

  private penalidade(): number {
    const n = this.lado;
    let r = 0;
    for (let y = 0; y < n; y++) {
      let cor = 0;
      let corrida = 0;
      const hist = [0, 0, 0, 0, 0, 0, 0];
      for (let x = 0; x < n; x++) {
        if (this.m[y][x] === cor) {
          corrida++;
          if (corrida === 5) r += 3;
          else if (corrida > 5) r++;
        } else {
          this.histAdd(corrida, hist);
          if (!cor) r += this.padroes(hist) * 40;
          cor = this.m[y][x];
          corrida = 1;
        }
      }
      r += this.terminar(cor, corrida, hist) * 40;
    }
    for (let x = 0; x < n; x++) {
      let cor = 0;
      let corrida = 0;
      const hist = [0, 0, 0, 0, 0, 0, 0];
      for (let y = 0; y < n; y++) {
        if (this.m[y][x] === cor) {
          corrida++;
          if (corrida === 5) r += 3;
          else if (corrida > 5) r++;
        } else {
          this.histAdd(corrida, hist);
          if (!cor) r += this.padroes(hist) * 40;
          cor = this.m[y][x];
          corrida = 1;
        }
      }
      r += this.terminar(cor, corrida, hist) * 40;
    }
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const c = this.m[y][x];
        if (c === this.m[y][x + 1] && c === this.m[y + 1][x] && c === this.m[y + 1][x + 1]) r += 3;
      }
    }
    let escuros = 0;
    for (const linha of this.m) for (const v of linha) escuros += v;
    const total = n * n;
    const k = Math.ceil(Math.abs(escuros * 20 - total * 10) / total) - 1;
    r += k * 10;
    return r;
  }

  private padroes(h: number[]): number {
    const n = h[1];
    const nucleo = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
    return (nucleo && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (nucleo && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
  }

  private terminar(cor: number, corrida: number, h: number[]): number {
    if (cor) {
      this.histAdd(corrida, h);
      corrida = 0;
    }
    corrida += this.lado;
    this.histAdd(corrida, h);
    return this.padroes(h);
  }

  private histAdd(corrida: number, h: number[]) {
    if (h[0] === 0) corrida += this.lado;
    h.pop();
    h.unshift(corrida);
  }
}

export interface OpcoesQr {
  /** 0 a 7 força a máscara; omitido escolhe a de menor penalidade. */
  mascara?: number;
  /** Força o modo de entrada; omitido escolhe sozinho. */
  modo?: Modo;
  versaoMinima?: number;
}

/** Gera o QR Code de um texto (UTF-8) com o nível de correção pedido. */
export function gerarQr(texto: string, ecc: NivelEcc, opc: OpcoesQr = {}): MatrizQr {
  const bytes = utf8(texto);
  const modo: Modo = opc.modo ?? escolherModo(texto);
  let versao = Math.max(1, opc.versaoMinima ?? 1);
  let bits: number[] = [];
  for (; ; versao++) {
    if (versao > 40) throw new Error("Texto grande demais para um QR Code.");
    bits = montarBits(modo, texto, bytes, versao);
    if (bits.length <= palavrasDeDados(versao, ecc) * 8) break;
  }
  const capacidade = palavrasDeDados(versao, ecc) * 8;
  for (let i = 0; i < 4 && bits.length < capacidade; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  for (let pad = 0xec; bits.length < capacidade; pad ^= 0xec ^ 0x11) acrescentar(bits, pad, 8);
  const dados: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dados.push(v);
  }
  const c = new Construtor(versao, ecc, dados, opc.mascara ?? -1);
  const modulos = new Uint8Array(c.lado * c.lado);
  for (let y = 0; y < c.lado; y++) for (let x = 0; x < c.lado; x++) modulos[y * c.lado + x] = c.m[y][x];
  return { tamanho: c.lado, modulos, versao, mascara: c.mascara };
}
