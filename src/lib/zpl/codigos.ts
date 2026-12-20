// Codificadores de código de barras lineares usados nas etiquetas ZPL:
// Code 128 (^BC), Code 39 (^B3), Interleaved 2 of 5 (^B2), EAN-13 (^BE), EAN-8 (^B8) e UPC-A (^BU).

export interface Linear {
  /** Larguras alternadas (barra, espaço, barra...) em módulos. No Code 39 e no ITF, 1 = estreito e 2 = largo. */
  corridas: number[];
  /** true quando 1 e 2 significam estreito e largo (a razão do ^BY vale). */
  largoEstreito: boolean;
  /** Texto da linha de interpretação (impresso embaixo das barras). */
  texto: string;
}

// ---------------------------------------------------------------- Code 128

const PADROES_128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
];

const START_A = 103;
const START_B = 104;
const START_C = 105;
const PARADA = 106;
const MUDAR_C = 99;
const MUDAR_B = 100;
const MUDAR_A = 101;
const FNC1 = 102;

type Conjunto = "A" | "B" | "C";
type Item = { t: "c"; v: number } | { t: "f" } | { t: "s"; conj: Conjunto };

/** Separa os códigos de invocação do ZPL (>9, >:, >;, >8, >5, >6, >7) do texto comum. */
function itensCode128(dados: string): { itens: Item[]; texto: string } {
  const itens: Item[] = [];
  let texto = "";
  for (let i = 0; i < dados.length; i++) {
    const ch = dados[i];
    if (ch === ">" && i + 1 < dados.length) {
      const prox = dados[i + 1];
      let item: Item | null = null;
      if (prox === "9" || prox === "7") item = { t: "s", conj: "A" };
      else if (prox === ":" || prox === "6") item = { t: "s", conj: "B" };
      else if (prox === ";" || prox === "5") item = { t: "s", conj: "C" };
      else if (prox === "8") item = { t: "f" };
      if (item) {
        itens.push(item);
        i++;
        continue;
      }
    }
    let v = dados.charCodeAt(i);
    if (v > 127) v = 63; // "?": o Code 128 só tem ASCII
    itens.push({ t: "c", v });
    texto += ch;
  }
  return { itens, texto };
}

function ehDigito(it: Item | undefined): boolean {
  return !!it && it.t === "c" && it.v >= 48 && it.v <= 57;
}

function valorEm(conj: "A" | "B", v: number): number {
  if (conj === "B") return v >= 32 ? v - 32 : 31; // controle não existe em B: vira "?"
  return v < 32 ? v + 64 : v - 32;
}

/**
 * Code 128. Com `automatico` (modo A do ZPL) escolhe sozinho os conjuntos A, B e C;
 * sem ele (modo N, o padrão da impressora) começa no conjunto B e só troca quando
 * os códigos de invocação (>9, >:, >;...) pedem, como a impressora faz.
 */
export function codificarCode128(dados: string, automatico = true): Linear {
  const { itens, texto } = itensCode128(dados);
  const valores: number[] = [];
  let conj: Conjunto | null = null;

  const corrida = (i: number) => {
    let n = 0;
    while (ehDigito(itens[i + n])) n++;
    return n;
  };
  const digitos = (i: number) => (itens[i] as { t: "c"; v: number }).v - 48;

  let i = 0;
  // Início: respeita o código de invocação explícito ou escolhe o melhor conjunto.
  if (itens.length && itens[0].t === "s") {
    conj = (itens[0] as { t: "s"; conj: Conjunto }).conj;
    valores.push(conj === "A" ? START_A : conj === "B" ? START_B : START_C);
    i = 1;
  } else {
    const c0 = corrida(0);
    const inteiro = c0 === itens.length;
    const primeiro = itens[0];
    if (automatico && (c0 >= 4 || (inteiro && c0 >= 2))) {
      conj = "C";
      valores.push(START_C);
      if (c0 % 2 === 1) {
        // quantidade ímpar de dígitos no início: o primeiro vai em B e o resto em C
        conj = "B";
        valores[0] = START_B;
        valores.push(valorEm("B", (itens[0] as { t: "c"; v: number }).v));
        i = 1;
        valores.push(MUDAR_C);
        conj = "C";
      }
    } else if (primeiro && primeiro.t === "c" && primeiro.v < 32) {
      conj = "A";
      valores.push(START_A);
    } else {
      conj = "B";
      valores.push(START_B);
    }
  }

  while (i < itens.length) {
    const it = itens[i];
    if (it.t === "s") {
      if (it.conj !== conj) {
        valores.push(it.conj === "A" ? MUDAR_A : it.conj === "B" ? MUDAR_B : MUDAR_C);
        conj = it.conj;
      }
      i++;
      continue;
    }
    if (it.t === "f") {
      valores.push(FNC1);
      i++;
      continue;
    }
    if (conj === "C") {
      if (ehDigito(it) && ehDigito(itens[i + 1])) {
        valores.push(digitos(i) * 10 + digitos(i + 1));
        i += 2;
        continue;
      }
      // sai de C
      const alvo: "A" | "B" = it.v < 32 ? "A" : "B";
      valores.push(alvo === "A" ? MUDAR_A : MUDAR_B);
      conj = alvo;
      continue;
    }
    // Em A ou B: entra em C se vier uma corrida longa de dígitos
    const run = automatico ? corrida(i) : 0;
    if (run >= 6 || (run >= 4 && i + run === itens.length)) {
      if (run % 2 === 1) {
        valores.push(valorEm(conj as "A" | "B", it.v));
        i++;
      }
      valores.push(MUDAR_C);
      conj = "C";
      continue;
    }
    if (conj === "A" && it.v > 95) {
      valores.push(MUDAR_B);
      conj = "B";
      continue;
    }
    if (conj === "B" && it.v < 32) {
      valores.push(MUDAR_A);
      conj = "A";
      continue;
    }
    valores.push(valorEm(conj as "A" | "B", it.v));
    i++;
  }

  let soma = valores[0];
  for (let k = 1; k < valores.length; k++) soma += valores[k] * k;
  valores.push(soma % 103);
  valores.push(PARADA);

  const corridas: number[] = [];
  for (const v of valores) for (const d of PADROES_128[v]) corridas.push(parseInt(d, 10));
  return { corridas, largoEstreito: false, texto };
}

// ---------------------------------------------------------------- Code 39

const PADROES_39: Record<string, string> = {
  " ": "nwwnnnwnn", "$": "nwnwnwnnn", "%": "nnnwnwnwn", "*": "nwnnwnwnn", "+": "nwnnnwnwn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", "/": "nwnwnnnwn",
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
  "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw", "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
  "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn", "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
  "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn", "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
  "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
};
const ORDEM_39 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";

export function codificarCode39(dados: string, comDigito = false): Linear {
  let texto = "";
  for (const ch of dados.toUpperCase()) if (ch !== "*" && PADROES_39[ch]) texto += ch;
  let tudo = texto;
  if (comDigito) {
    let soma = 0;
    for (const ch of texto) soma += ORDEM_39.indexOf(ch);
    tudo += ORDEM_39[soma % 43];
  }
  const corridas: number[] = [];
  const caracteres = "*" + tudo + "*";
  for (let i = 0; i < caracteres.length; i++) {
    if (i > 0) corridas.push(1); // espaço estreito entre caracteres
    for (const e of PADROES_39[caracteres[i]]) corridas.push(e === "w" ? 2 : 1);
  }
  return { corridas, largoEstreito: true, texto: comDigito ? tudo : texto };
}

// ---------------------------------------------------------------- Interleaved 2 of 5

const PADROES_ITF = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];

export function codificarItf(dados: string, comDigito = false): Linear {
  let d = dados.replace(/[^0-9]/g, "");
  if (comDigito) {
    let soma = 0;
    for (let i = 0; i < d.length; i++) soma += parseInt(d[d.length - 1 - i], 10) * (i % 2 === 0 ? 3 : 1);
    d += String((10 - (soma % 10)) % 10);
  }
  if (d.length % 2 === 1) d = "0" + d;
  const corridas: number[] = [1, 1, 1, 1];
  for (let i = 0; i < d.length; i += 2) {
    const barras = PADROES_ITF[parseInt(d[i], 10)];
    const espacos = PADROES_ITF[parseInt(d[i + 1], 10)];
    for (let k = 0; k < 5; k++) {
      corridas.push(barras[k] === "w" ? 2 : 1);
      corridas.push(espacos[k] === "w" ? 2 : 1);
    }
  }
  corridas.push(2, 1, 1);
  return { corridas, largoEstreito: true, texto: d };
}

// ---------------------------------------------------------------- EAN / UPC

const COD_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const COD_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const COD_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARIDADE = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function digitoVerificadorEan(semDigito: string): number {
  let soma = 0;
  for (let i = 0; i < semDigito.length; i++) {
    const d = parseInt(semDigito[semDigito.length - 1 - i], 10);
    soma += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (soma % 10)) % 10;
}

function modulosParaCorridas(bits: string): number[] {
  const r: number[] = [];
  let atual = bits[0];
  let n = 0;
  if (atual === "0") r.push(0);
  for (const b of bits) {
    if (b === atual) n++;
    else {
      r.push(n);
      atual = b;
      n = 1;
    }
  }
  r.push(n);
  return r;
}

export function codificarEan13(dados: string): Linear {
  let d = dados.replace(/[^0-9]/g, "");
  if (d.length < 12) d = d.padStart(12, "0");
  d = d.slice(0, 12);
  d += String(digitoVerificadorEan(d));
  const par = PARIDADE[parseInt(d[0], 10)];
  let bits = "101";
  for (let i = 0; i < 6; i++) bits += (par[i] === "L" ? COD_L : COD_G)[parseInt(d[i + 1], 10)];
  bits += "01010";
  for (let i = 7; i < 13; i++) bits += COD_R[parseInt(d[i], 10)];
  bits += "101";
  return { corridas: modulosParaCorridas(bits), largoEstreito: false, texto: d };
}

export function codificarUpcA(dados: string): Linear {
  let d = dados.replace(/[^0-9]/g, "");
  if (d.length < 11) d = d.padStart(11, "0");
  d = d.slice(0, 11);
  d += String(digitoVerificadorEan(d));
  let bits = "101";
  for (let i = 0; i < 6; i++) bits += COD_L[parseInt(d[i], 10)];
  bits += "01010";
  for (let i = 6; i < 12; i++) bits += COD_R[parseInt(d[i], 10)];
  bits += "101";
  return { corridas: modulosParaCorridas(bits), largoEstreito: false, texto: d };
}

export function codificarEan8(dados: string): Linear {
  let d = dados.replace(/[^0-9]/g, "");
  if (d.length < 7) d = d.padStart(7, "0");
  d = d.slice(0, 7);
  d += String(digitoVerificadorEan(d));
  let bits = "101";
  for (let i = 0; i < 4; i++) bits += COD_L[parseInt(d[i], 10)];
  bits += "01010";
  for (let i = 4; i < 8; i++) bits += COD_R[parseInt(d[i], 10)];
  bits += "101";
  return { corridas: modulosParaCorridas(bits), largoEstreito: false, texto: d };
}
