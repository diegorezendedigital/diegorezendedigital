// Descompactação (zlib/deflate) e leitura de arquivos .zip, sem dependências.
// Serve para os gráficos ":Z64:" do ZPL e para arquivos .zip com as etiquetas.

const BASE_COMP = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const EXTRA_COMP = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BASE_DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const EXTRA_DIST = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDEM_COMPRIMENTOS = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface Arvore {
  contagem: Uint16Array;
  simbolos: Uint16Array;
}

function construirArvore(comprimentos: Uint8Array, inicio: number, n: number): Arvore {
  const contagem = new Uint16Array(16);
  const simbolos = new Uint16Array(n);
  for (let i = 0; i < n; i++) contagem[comprimentos[inicio + i]]++;
  contagem[0] = 0;
  const desloc = new Uint16Array(16);
  let soma = 0;
  for (let i = 0; i < 16; i++) {
    desloc[i] = soma;
    soma += contagem[i];
  }
  for (let i = 0; i < n; i++) {
    const c = comprimentos[inicio + i];
    if (c) simbolos[desloc[c]++] = i;
  }
  return { contagem, simbolos };
}

class Leitor {
  pos = 0;
  bits = 0;
  nBits = 0;
  saida = new Uint8Array(1 << 16);
  tam = 0;
  constructor(public dados: Uint8Array) {}

  bit(): number {
    if (this.nBits === 0) {
      if (this.pos >= this.dados.length) throw new Error("Dados compactados incompletos.");
      this.bits = this.dados[this.pos++];
      this.nBits = 8;
    }
    const b = this.bits & 1;
    this.bits >>>= 1;
    this.nBits--;
    return b;
  }

  lerBits(n: number, base: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v |= this.bit() << i;
    return v + base;
  }

  decodificar(a: Arvore): number {
    let soma = 0;
    let atual = 0;
    let len = 0;
    do {
      atual = 2 * atual + this.bit();
      len++;
      if (len > 15) throw new Error("Dados compactados inválidos.");
      soma += a.contagem[len];
      atual -= a.contagem[len];
    } while (atual >= 0);
    return a.simbolos[soma + atual];
  }

  escrever(b: number) {
    if (this.tam === this.saida.length) {
      const novo = new Uint8Array(this.saida.length * 2);
      novo.set(this.saida);
      this.saida = novo;
    }
    this.saida[this.tam++] = b;
  }
}

let fixasCriadas = false;
let fixaL: Arvore;
let fixaD: Arvore;
function arvoresFixas() {
  if (!fixasCriadas) {
    const c = new Uint8Array(288);
    for (let i = 0; i < 144; i++) c[i] = 8;
    for (let i = 144; i < 256; i++) c[i] = 9;
    for (let i = 256; i < 280; i++) c[i] = 7;
    for (let i = 280; i < 288; i++) c[i] = 8;
    fixaL = construirArvore(c, 0, 288);
    const d = new Uint8Array(30).fill(5);
    fixaD = construirArvore(d, 0, 30);
    fixasCriadas = true;
  }
  return { fixaL, fixaD };
}

function blocoComprimido(l: Leitor, arvL: Arvore, arvD: Arvore) {
  for (;;) {
    let sim = l.decodificar(arvL);
    if (sim === 256) return;
    if (sim < 256) {
      l.escrever(sim);
      continue;
    }
    sim -= 257;
    const comp = l.lerBits(EXTRA_COMP[sim], BASE_COMP[sim]);
    const ds = l.decodificar(arvD);
    const dist = l.lerBits(EXTRA_DIST[ds], BASE_DIST[ds]);
    if (dist > l.tam) throw new Error("Dados compactados inválidos.");
    for (let i = 0; i < comp; i++) l.escrever(l.saida[l.tam - dist]);
  }
}

/** Descompacta dados deflate. Com `bruto` falso, espera o cabeçalho zlib (2 bytes) e ignora o final. */
export function inflar(dados: Uint8Array, bruto = false): Uint8Array {
  const l = new Leitor(dados);
  if (!bruto) l.pos = 2;
  let ultimo = 0;
  do {
    ultimo = l.bit();
    const tipo = l.lerBits(2, 0);
    if (tipo === 0) {
      l.nBits = 0; // descarta os bits que sobraram no byte
      const len = l.dados[l.pos] | (l.dados[l.pos + 1] << 8);
      l.pos += 4;
      for (let i = 0; i < len; i++) l.escrever(l.dados[l.pos++]);
    } else if (tipo === 1) {
      const { fixaL, fixaD } = arvoresFixas();
      blocoComprimido(l, fixaL, fixaD);
    } else if (tipo === 2) {
      const hlit = l.lerBits(5, 257);
      const hdist = l.lerBits(5, 1);
      const hclen = l.lerBits(4, 4);
      const comps = new Uint8Array(320);
      for (let i = 0; i < hclen; i++) comps[ORDEM_COMPRIMENTOS[i]] = l.lerBits(3, 0);
      const arvC = construirArvore(comps, 0, 19);
      const total = hlit + hdist;
      const tabela = new Uint8Array(total + 140);
      let n = 0;
      while (n < total) {
        const sim = l.decodificar(arvC);
        if (sim < 16) {
          tabela[n++] = sim;
        } else {
          let prev = 0;
          let rep = 0;
          if (sim === 16) {
            prev = tabela[n - 1];
            rep = l.lerBits(2, 3);
          } else if (sim === 17) rep = l.lerBits(3, 3);
          else rep = l.lerBits(7, 11);
          while (rep--) tabela[n++] = prev;
        }
      }
      const arvL = construirArvore(tabela, 0, hlit);
      const arvD = construirArvore(tabela, hlit, hdist);
      blocoComprimido(l, arvL, arvD);
    } else {
      throw new Error("Dados compactados inválidos.");
    }
  } while (!ultimo);
  return l.saida.slice(0, l.tam);
}

export interface EntradaZip {
  nome: string;
  dados: Uint8Array;
}

/** Lê um .zip (métodos "armazenado" e "deflate"). Devolve só os arquivos, na ordem do diretório. */
export function lerZip(bytes: Uint8Array): EntradaZip[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  if (fim < 0) throw new Error("Arquivo .zip inválido.");
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const saida: EntradaZip[] = [];
  for (let i = 0; i < total; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const metodo = v.getUint16(p + 10, true);
    const tamComp = v.getUint32(p + 20, true);
    const nomeLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const comentLen = v.getUint16(p + 32, true);
    const posLocal = v.getUint32(p + 42, true);
    const nome = new TextDecoder("utf-8").decode(bytes.subarray(p + 46, p + 46 + nomeLen));
    p += 46 + nomeLen + extraLen + comentLen;
    if (nome.endsWith("/")) continue;
    if (v.getUint32(posLocal, true) !== 0x04034b50) continue;
    const ini = posLocal + 30 + v.getUint16(posLocal + 26, true) + v.getUint16(posLocal + 28, true);
    const comp = bytes.subarray(ini, ini + tamComp);
    if (metodo === 0) saida.push({ nome, dados: comp.slice() });
    else if (metodo === 8) saida.push({ nome, dados: inflar(comp, true) });
  }
  return saida;
}
