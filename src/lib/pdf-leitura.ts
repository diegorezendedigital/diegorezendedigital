// Leitor de texto de PDF, sem dependências, para rodar no navegador.
// Não é um leitor completo de PDF: acha as páginas, interpreta o conteúdo e devolve os trechos de texto com a
// posição na página. Isso basta para remontar tabelas, como a lista de produtos do inbound do Full.
// Lê PDFs comuns (tabela de referências clássica ou fluxos de objetos, texto compactado com Flate, fontes simples
// e fontes compostas com ToUnicode). Não lê PDF com senha, nem imagem digitalizada (sem texto).

import { inflar } from "@/lib/zpl/compactacao";

export class ErroPdf extends Error {}

export interface TrechoTexto {
  /** Posição do começo do texto, em pontos, a partir da borda esquerda da página. */
  x: number;
  /** Posição do fim do texto. */
  x1: number;
  /** Linha de base, em pontos, a partir da borda de baixo da página (cresce para cima). */
  y: number;
  /** Tamanho da letra, em pontos. */
  tam: number;
  texto: string;
}

export interface PaginaPdf {
  numero: number;
  largura: number;
  altura: number;
  trechos: TrechoTexto[];
}

export interface LeituraPdf {
  paginas: PaginaPdf[];
  avisos: string[];
}

// ---------------------------------------------------------------- objetos do PDF

class Nome {
  constructor(readonly v: string) {}
}
class Ref {
  constructor(readonly n: number) {}
}
class Cadeia {
  constructor(readonly v: string) {}
}
class Palavra {
  constructor(readonly v: string) {}
}
type Dic = Map<string, Obj>;
class Fluxo {
  constructor(
    readonly dic: Dic,
    readonly ini: number,
    readonly fim: number,
  ) {}
}
type Obj = number | boolean | null | Nome | Ref | Cadeia | Fluxo | Obj[] | Dic;

const FIM = Symbol("fim");

function ehEspaco(c: number): boolean {
  return c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
}
function ehDelimitador(c: number): boolean {
  return c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
}

const REFERENCIA = /\s+\d+\s+R(?=[\s[\]<>/()%]|$)/y;
const NUMERO = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Lê objetos e operadores de um texto (arquivo inteiro, fluxo de objetos ou conteúdo de página). */
class Leitor {
  constructor(
    readonly s: string,
    public p = 0,
  ) {}

  pular(): void {
    const s = this.s;
    for (;;) {
      const c = s.charCodeAt(this.p);
      if (c === 37) {
        while (this.p < s.length) {
          const d = s.charCodeAt(this.p);
          if (d === 10 || d === 13) break;
          this.p++;
        }
      } else if (ehEspaco(c)) this.p++;
      else return;
    }
  }

  proximo(): Obj | Palavra | typeof FIM {
    this.pular();
    const s = this.s;
    if (this.p >= s.length) return FIM;
    const c = s.charCodeAt(this.p);
    if (c === 47) return this.nome();
    if (c === 40) return this.cadeia();
    if (c === 60) {
      if (s.charCodeAt(this.p + 1) === 60) {
        this.p += 2;
        return this.dicionario();
      }
      return this.hex();
    }
    if (c === 91) {
      this.p++;
      return this.matriz();
    }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) {
      this.p++;
      return new Palavra(String.fromCharCode(c));
    }
    const ini = this.p;
    while (this.p < s.length) {
      const d = s.charCodeAt(this.p);
      if (ehEspaco(d) || ehDelimitador(d)) break;
      this.p++;
    }
    const tk = s.slice(ini, this.p);
    if (NUMERO.test(tk)) {
      const v = parseFloat(tk);
      if (/^\d+$/.test(tk)) {
        REFERENCIA.lastIndex = this.p;
        if (REFERENCIA.test(s)) {
          this.p = REFERENCIA.lastIndex;
          return new Ref(v);
        }
      }
      return v;
    }
    if (tk === "true") return true;
    if (tk === "false") return false;
    if (tk === "null") return null;
    return new Palavra(tk);
  }

  private nome(): Nome {
    const s = this.s;
    const ini = ++this.p;
    while (this.p < s.length) {
      const d = s.charCodeAt(this.p);
      if (ehEspaco(d) || ehDelimitador(d)) break;
      this.p++;
    }
    const bruto = s.slice(ini, this.p);
    return new Nome(bruto.indexOf("#") < 0 ? bruto : bruto.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
  }

  private cadeia(): Cadeia {
    const s = this.s;
    this.p++;
    let nivel = 1;
    let r = "";
    while (this.p < s.length) {
      const c = s[this.p++];
      if (c === "\\") {
        const e = s[this.p++];
        if (e === "n") r += "\n";
        else if (e === "r") r += "\r";
        else if (e === "t") r += "\t";
        else if (e === "b") r += "\b";
        else if (e === "f") r += "\f";
        else if (e === "\r") {
          if (s[this.p] === "\n") this.p++;
        } else if (e === "\n") {
          // continuação de linha
        } else if (e >= "0" && e <= "7") {
          let o = e;
          for (let i = 0; i < 2 && s[this.p] >= "0" && s[this.p] <= "7"; i++) o += s[this.p++];
          r += String.fromCharCode(parseInt(o, 8) & 255);
        } else if (e !== undefined) r += e;
      } else if (c === "(") {
        nivel++;
        r += c;
      } else if (c === ")") {
        if (--nivel === 0) break;
        r += c;
      } else r += c;
    }
    return new Cadeia(r);
  }

  private hex(): Cadeia {
    const s = this.s;
    this.p++;
    let h = "";
    while (this.p < s.length) {
      const c = s[this.p++];
      if (c === ">") break;
      if (/[0-9A-Fa-f]/.test(c)) h += c;
    }
    if (h.length % 2) h += "0";
    let r = "";
    for (let i = 0; i < h.length; i += 2) r += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return new Cadeia(r);
  }

  private dicionario(): Dic {
    const d: Dic = new Map();
    for (;;) {
      this.pular();
      if (this.p >= this.s.length) break;
      if (this.s.startsWith(">>", this.p)) {
        this.p += 2;
        break;
      }
      const k = this.proximo();
      if (k === FIM) break;
      if (!(k instanceof Nome)) continue;
      this.pular();
      if (this.s.startsWith(">>", this.p)) {
        d.set(k.v, null);
        this.p += 2;
        break;
      }
      const v = this.proximo();
      if (v === FIM) break;
      if (v instanceof Palavra) continue;
      d.set(k.v, v);
    }
    return d;
  }

  private matriz(): Obj[] {
    const a: Obj[] = [];
    for (;;) {
      this.pular();
      if (this.p >= this.s.length) break;
      if (this.s.charCodeAt(this.p) === 93) {
        this.p++;
        break;
      }
      const v = this.proximo();
      if (v === FIM) break;
      if (v instanceof Palavra) continue;
      a.push(v);
    }
    return a;
  }
}

function latin1(b: Uint8Array): string {
  let r = "";
  const BLOCO = 0x4000;
  for (let i = 0; i < b.length; i += BLOCO) {
    r += String.fromCharCode.apply(null, b.subarray(i, i + BLOCO) as unknown as number[]);
  }
  return r;
}

// ---------------------------------------------------------------- documento

class Documento {
  readonly s: string;
  private offs = new Map<number, number>();
  private cache = new Map<number, Obj>();
  private comp = new Map<number, Obj>();
  readonly avisos: string[] = [];

  constructor(readonly bytes: Uint8Array) {
    this.s = latin1(bytes);
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    for (let m = re.exec(this.s); m; m = re.exec(this.s)) this.offs.set(parseInt(m[1], 10), re.lastIndex);
    if (this.s.indexOf("/ObjStm") >= 0) this.abrirFluxosDeObjetos();
  }

  obter(n: number): Obj {
    const c = this.cache.get(n);
    if (c !== undefined) return c;
    const k = this.comp.get(n);
    if (k !== undefined) return k;
    const off = this.offs.get(n);
    if (off === undefined) return null;
    this.cache.set(n, null);
    const lr = new Leitor(this.s, off);
    const v = lr.proximo();
    let obj: Obj = v === FIM || v instanceof Palavra ? null : v;
    if (obj instanceof Map) {
      lr.pular();
      if (this.s.startsWith("stream", lr.p)) obj = this.criarFluxo(obj, lr.p + 6);
    }
    this.cache.set(n, obj);
    return obj;
  }

  private criarFluxo(dic: Dic, depoisDeStream: number): Fluxo {
    const s = this.s;
    let p = depoisDeStream;
    if (s.charCodeAt(p) === 13) {
      p++;
      if (s.charCodeAt(p) === 10) p++;
    } else if (s.charCodeAt(p) === 10) p++;
    const L = this.deref(dic.get("Length"));
    let fim = -1;
    if (typeof L === "number" && L >= 0 && p + L <= s.length && /^\s*endstream/.test(s.slice(p + L, p + L + 24))) fim = p + L;
    if (fim < 0) {
      const i = s.indexOf("endstream", p);
      fim = i < 0 ? s.length : i;
      if (s.charCodeAt(fim - 1) === 10) fim--;
      if (s.charCodeAt(fim - 1) === 13) fim--;
    }
    return new Fluxo(dic, p, fim);
  }

  deref(o: Obj | undefined): Obj {
    let v: Obj = o === undefined ? null : o;
    for (let i = 0; i < 30 && v instanceof Ref; i++) v = this.obter(v.n);
    return v instanceof Ref ? null : v;
  }

  /** Dicionário do objeto (o de um fluxo também vale). */
  dic(o: Obj | undefined): Dic | undefined {
    const v = this.deref(o);
    if (v instanceof Fluxo) return v.dic;
    return v instanceof Map ? v : undefined;
  }

  num(o: Obj | undefined): number | undefined {
    const v = this.deref(o);
    return typeof v === "number" ? v : undefined;
  }

  nome(o: Obj | undefined): string {
    const v = this.deref(o);
    return v instanceof Nome ? v.v : "";
  }

  arr(o: Obj | undefined): Obj[] | undefined {
    const v = this.deref(o);
    return Array.isArray(v) ? v : undefined;
  }

  /** Bytes do fluxo, já descompactados. */
  dados(f: Fluxo): Uint8Array {
    let d = this.bytes.subarray(f.ini, f.fim);
    const filtro = this.deref(f.dic.get("Filter") ?? f.dic.get("F"));
    const lista: Obj[] = Array.isArray(filtro) ? filtro : filtro === null ? [] : [filtro];
    for (const item of lista) {
      const nome = this.nome(item);
      if (nome === "FlateDecode" || nome === "Fl") d = inflar(d);
      else throw new ErroPdf(`Esse PDF usa uma compactação (${nome || "desconhecida"}) que a ferramenta ainda não lê.`);
    }
    return d;
  }

  texto(f: Fluxo): string {
    return latin1(this.dados(f));
  }

  private abrirFluxosDeObjetos(): void {
    const nums = Array.from(this.offs.keys());
    for (const n of nums) {
      const o = this.obter(n);
      if (!(o instanceof Fluxo) || this.nome(o.dic.get("Type")) !== "ObjStm") continue;
      try {
        const txt = this.texto(o);
        const quantos = this.num(o.dic.get("N")) ?? 0;
        const primeiro = this.num(o.dic.get("First")) ?? 0;
        const cab = new Leitor(txt, 0);
        const pares: [number, number][] = [];
        for (let i = 0; i < quantos; i++) {
          const a = cab.proximo();
          const b = cab.proximo();
          if (typeof a === "number" && typeof b === "number") pares.push([a, b]);
        }
        for (const [num, off] of pares) {
          if (this.offs.has(num) || this.comp.has(num)) continue;
          const v = new Leitor(txt, primeiro + off).proximo();
          if (v !== FIM && !(v instanceof Palavra)) this.comp.set(num, v);
        }
      } catch {
        this.avisos.push("Parte do PDF não pôde ser aberta.");
      }
    }
  }
}

// ---------------------------------------------------------------- codificações de fonte

const NOMES_GLIFOS: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const ascii =
    "space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash " +
    "zero one two three four five six seven eight nine colon semicolon less equal greater question at";
  ascii.split(" ").forEach((n, i) => m.set(n, String.fromCharCode(32 + i)));
  for (let c = 65; c <= 90; c++) m.set(String.fromCharCode(c), String.fromCharCode(c));
  for (let c = 97; c <= 122; c++) m.set(String.fromCharCode(c), String.fromCharCode(c));
  "bracketleft backslash bracketright asciicircum underscore grave".split(" ").forEach((n, i) => m.set(n, String.fromCharCode(91 + i)));
  "braceleft bar braceright asciitilde".split(" ").forEach((n, i) => m.set(n, String.fromCharCode(123 + i)));
  const latin1Nomes =
    "space exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot hyphen registered macron " +
    "degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown " +
    "Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis " +
    "Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls " +
    "agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis " +
    "eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis";
  latin1Nomes.split(" ").forEach((n, i) => {
    if (!m.has(n)) m.set(n, String.fromCharCode(160 + i));
  });
  const extras: [string, number][] = [
    ["bullet", 0x2022], ["endash", 0x2013], ["emdash", 0x2014], ["quoteleft", 0x2018], ["quoteright", 0x2019], ["quotedblleft", 0x201c],
    ["quotedblright", 0x201d], ["quotesinglbase", 0x201a], ["quotedblbase", 0x201e], ["ellipsis", 0x2026], ["dagger", 0x2020], ["daggerdbl", 0x2021],
    ["perthousand", 0x2030], ["guilsinglleft", 0x2039], ["guilsinglright", 0x203a], ["Euro", 0x20ac], ["trademark", 0x2122], ["fi", 0xfb01],
    ["fl", 0xfb02], ["OE", 0x152], ["oe", 0x153], ["Scaron", 0x160], ["scaron", 0x161], ["Zcaron", 0x17d], ["zcaron", 0x17e], ["Ydieresis", 0x178],
    ["florin", 0x192], ["circumflex", 0x2c6], ["tilde", 0x2dc], ["minus", 0x2212], ["fraction", 0x2044], ["dotlessi", 0x131], ["Lslash", 0x141],
    ["lslash", 0x142], ["nbspace", 160], ["sfthyphen", 173],
  ];
  for (const [n, c] of extras) m.set(n, String.fromCharCode(c));
  return m;
})();

function glifoParaTexto(nome: string): string {
  const k = NOMES_GLIFOS.get(nome);
  if (k !== undefined) return k;
  let m = /^uni([0-9A-Fa-f]{4})/.exec(nome);
  if (m) return String.fromCharCode(parseInt(m[1], 16));
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(nome);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  return "";
}

// Metade de cima (códigos 128 a 255) das codificações usadas pelos PDFs.
const MAC_ROMAN_ALTA =
  "ÄÅÇÉÑÖÜáàâäãåçéè" + "êëíìîïñóòôöõúùûü" + "†°¢£§•¶ß®©™´¨≠ÆØ" + "∞±≤≥¥µ∂∑∏π∫ªºΩæø" + "¿¡¬√ƒ≈∆«»… ÀÃÕŒœ" + "–—“”‘’÷◊ÿŸ⁄¤‹›ﬁﬂ" + "‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ" + "\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
const WIN_ANSI_80_9F = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

function tabelaBase(nome: string): string[] {
  const t: string[] = [];
  for (let c = 0; c < 256; c++) {
    if (c < 32) t.push("");
    else if (c < 127) t.push(String.fromCharCode(c));
    else if (c < 128) t.push("");
    else if (nome === "MacRomanEncoding") t.push(MAC_ROMAN_ALTA[c - 128] ?? "");
    else if (c < 160) t.push(WIN_ANSI_80_9F[c - 128] ?? "");
    else t.push(String.fromCharCode(c));
  }
  return t;
}

/** Lê um mapa ToUnicode (CMap): código da fonte para texto. */
function lerMapaDeTexto(txt: string): Map<number, string> {
  const mapa = new Map<number, string>();
  const lr = new Leitor(txt, 0);
  const paraNumero = (c: Cadeia): number => {
    let n = 0;
    for (let i = 0; i < c.v.length; i++) n = n * 256 + c.v.charCodeAt(i);
    return n;
  };
  const paraTexto = (c: Cadeia): string => {
    let r = "";
    for (let i = 0; i + 1 < c.v.length; i += 2) r += String.fromCharCode(c.v.charCodeAt(i) * 256 + c.v.charCodeAt(i + 1));
    if (c.v.length === 1) r = c.v;
    return r;
  };
  for (;;) {
    const t = lr.proximo();
    if (t === FIM) break;
    if (!(t instanceof Palavra)) continue;
    if (t.v === "beginbfchar") {
      for (;;) {
        const a = lr.proximo();
        if (a === FIM || a instanceof Palavra) break;
        const b = lr.proximo();
        if (a instanceof Cadeia && b instanceof Cadeia) mapa.set(paraNumero(a), paraTexto(b));
      }
    } else if (t.v === "beginbfrange") {
      for (;;) {
        const a = lr.proximo();
        if (a === FIM || a instanceof Palavra) break;
        const b = lr.proximo();
        const c = lr.proximo();
        if (!(a instanceof Cadeia) || !(b instanceof Cadeia)) continue;
        const ini = paraNumero(a);
        const fim = Math.min(paraNumero(b), ini + 65535);
        if (c instanceof Cadeia) {
          const base = paraTexto(c);
          for (let k = ini; k <= fim; k++) {
            if (!base) break;
            mapa.set(k, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (k - ini)));
          }
        } else if (Array.isArray(c)) {
          for (let k = ini; k <= fim && k - ini < c.length; k++) {
            const d = c[k - ini];
            if (d instanceof Cadeia) mapa.set(k, paraTexto(d));
          }
        }
      }
    }
  }
  return mapa;
}

// ---------------------------------------------------------------- fontes

interface Fonte {
  bytes: 1 | 2;
  /** Texto de um código da fonte. */
  texto(cod: number): string;
  /** Largura do código, em milésimos do tamanho da letra. */
  largura(cod: number): number;
}

function criarFonte(doc: Documento, d: Dic): Fonte {
  const sub = doc.nome(d.get("Subtype"));
  const tu = doc.deref(d.get("ToUnicode"));
  let mapa: Map<number, string> | null = null;
  if (tu instanceof Fluxo) {
    try {
      mapa = lerMapaDeTexto(doc.texto(tu));
    } catch {
      mapa = null;
    }
  }

  if (sub === "Type0") {
    const enc = doc.deref(d.get("Encoding"));
    const encNome = enc instanceof Nome ? enc.v : "";
    const filhas = doc.arr(d.get("DescendantFonts"));
    const filha = filhas && filhas.length ? doc.dic(filhas[0]) : undefined;
    const dw = (filha && doc.num(filha.get("DW"))) ?? 1000;
    const larguras = new Map<number, number>();
    const W = filha ? doc.arr(filha.get("W")) : undefined;
    if (W) {
      for (let i = 0; i < W.length; ) {
        const c0 = doc.num(W[i]);
        const seg = doc.deref(W[i + 1]);
        if (c0 === undefined) break;
        if (Array.isArray(seg)) {
          seg.forEach((w, k) => {
            const n = doc.num(w);
            if (n !== undefined) larguras.set(c0 + k, n);
          });
          i += 2;
        } else {
          const c1 = doc.num(seg);
          const w = doc.num(W[i + 2]);
          if (c1 !== undefined && w !== undefined) for (let c = c0; c <= Math.min(c1, c0 + 65535); c++) larguras.set(c, w);
          i += 3;
        }
      }
    }
    const unicode = /UCS2|UTF16/.test(encNome);
    return {
      bytes: 2,
      texto: (c) => (mapa && mapa.has(c) ? (mapa.get(c) as string) : unicode ? String.fromCharCode(c) : ""),
      largura: (c) => larguras.get(c) ?? dw,
    };
  }

  const enc = doc.deref(d.get("Encoding"));
  let baseNome = "";
  let diferencas: Obj[] | undefined;
  if (enc instanceof Nome) baseNome = enc.v;
  else if (enc instanceof Map) {
    baseNome = doc.nome(enc.get("BaseEncoding"));
    diferencas = doc.arr(enc.get("Differences"));
  }
  const tab = tabelaBase(baseNome);
  if (diferencas) {
    let cod = 0;
    for (const it of diferencas) {
      const v = doc.deref(it);
      if (typeof v === "number") cod = v;
      else if (v instanceof Nome) {
        if (cod >= 0 && cod < 256) tab[cod] = glifoParaTexto(v.v);
        cod++;
      }
    }
  }
  if (mapa) {
    for (let c = 0; c < 256; c++) {
      const t = mapa.get(c);
      if (t !== undefined) tab[c] = t;
    }
  }
  const primeiro = doc.num(d.get("FirstChar")) ?? 0;
  const lista = doc.arr(d.get("Widths"));
  const larguras = lista ? lista.map((w) => doc.num(w) ?? 0) : [];
  const desc = doc.dic(d.get("FontDescriptor"));
  const ausente = (desc && doc.num(desc.get("MissingWidth"))) ?? 500;
  return {
    bytes: 1,
    texto: (c) => tab[c] ?? "",
    largura: (c) => (lista && c >= primeiro && c - primeiro < larguras.length ? larguras[c - primeiro] : ausente),
  };
}

// ---------------------------------------------------------------- conteúdo da página

type Matriz = number[];
const IDENTIDADE: Matriz = [1, 0, 0, 1, 0, 0];

function multiplicar(a: Matriz, b: Matriz): Matriz {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

interface EstadoGrafico {
  ctm: Matriz;
  fonte: Fonte | null;
  tam: number;
  tc: number;
  tw: number;
  th: number;
  tl: number;
  ts: number;
}

class Interprete {
  private fontes = new Map<unknown, Fonte | null>();
  trechos: TrechoTexto[] = [];
  private operacoes = 0;

  constructor(private doc: Documento) {}

  private fonteDe(res: Dic | undefined, nome: string): Fonte | null {
    const fontes = res ? this.doc.dic(res.get("Font")) : undefined;
    const bruto = fontes ? fontes.get(nome) : undefined;
    if (bruto === undefined) return null;
    const chave: unknown = bruto instanceof Ref ? bruto.n : bruto;
    if (this.fontes.has(chave)) return this.fontes.get(chave) ?? null;
    const d = this.doc.dic(bruto);
    let f: Fonte | null = null;
    if (d) {
      try {
        f = criarFonte(this.doc, d);
      } catch {
        f = null;
      }
    }
    this.fontes.set(chave, f);
    return f;
  }

  executar(conteudo: string, res: Dic | undefined, ctmInicial: Matriz, nivel: number): void {
    const doc = this.doc;
    const lr = new Leitor(conteudo, 0);
    let st: EstadoGrafico = { ctm: ctmInicial, fonte: null, tam: 0, tc: 0, tw: 0, th: 1, tl: 0, ts: 0 };
    const pilha: EstadoGrafico[] = [];
    let tm: Matriz = IDENTIDADE;
    let tlm: Matriz = IDENTIDADE;
    let ops: (Obj | Palavra)[] = [];

    const numero = (i: number): number => {
      const v = ops[i];
      return typeof v === "number" ? v : 0;
    };

    const proximaLinha = (tx: number, ty: number) => {
      tlm = multiplicar([1, 0, 0, 1, tx, ty], tlm);
      tm = tlm;
    };

    const mostrar = (itens: (string | number)[]) => {
      const f = st.fonte;
      if (!f) return;
      const ini = multiplicar(tm, st.ctm);
      const x0 = ini[4] + st.ts * ini[2];
      const y0 = ini[5] + st.ts * ini[3];
      const tamDisp = Math.abs(st.tam) * Math.hypot(ini[2], ini[3]);
      let texto = "";
      for (const it of itens) {
        if (typeof it === "number") {
          const tx = (-it / 1000) * st.tam * st.th;
          tm = multiplicar([1, 0, 0, 1, tx, 0], tm);
          if (-it > 180 && texto && !texto.endsWith(" ")) texto += " ";
          continue;
        }
        const passo = f.bytes;
        for (let i = 0; i + passo <= it.length; i += passo) {
          const cod = passo === 1 ? it.charCodeAt(i) : it.charCodeAt(i) * 256 + it.charCodeAt(i + 1);
          texto += f.texto(cod);
          const tx = ((f.largura(cod) / 1000) * st.tam + st.tc + (passo === 1 && cod === 32 ? st.tw : 0)) * st.th;
          tm = multiplicar([1, 0, 0, 1, tx, 0], tm);
        }
      }
      const fim = multiplicar(tm, st.ctm);
      if (texto.trim() && this.trechos.length < 400000) {
        this.trechos.push({ x: x0, x1: fim[4] + st.ts * fim[2], y: y0, tam: tamDisp, texto });
      }
    };

    for (;;) {
      const t = lr.proximo();
      if (t === FIM) break;
      if (!(t instanceof Palavra)) {
        ops.push(t);
        if (ops.length > 64) ops.shift();
        continue;
      }
      if (++this.operacoes > 3000000) throw new ErroPdf("Esse PDF é complexo demais para ler aqui.");
      switch (t.v) {
        case "q":
          pilha.push({ ...st });
          break;
        case "Q": {
          const anterior = pilha.pop();
          if (anterior) st = anterior;
          break;
        }
        case "cm":
          st = { ...st, ctm: multiplicar([numero(0), numero(1), numero(2), numero(3), numero(4), numero(5)], st.ctm) };
          break;
        case "BT":
          tm = IDENTIDADE;
          tlm = IDENTIDADE;
          break;
        case "Tf": {
          const n = ops[0];
          st.fonte = n instanceof Nome ? this.fonteDe(res, n.v) : null;
          st.tam = numero(1);
          break;
        }
        case "Tc":
          st.tc = numero(0);
          break;
        case "Tw":
          st.tw = numero(0);
          break;
        case "Tz":
          st.th = numero(0) / 100;
          break;
        case "TL":
          st.tl = numero(0);
          break;
        case "Ts":
          st.ts = numero(0);
          break;
        case "Td":
          proximaLinha(numero(0), numero(1));
          break;
        case "TD":
          st.tl = -numero(1);
          proximaLinha(numero(0), numero(1));
          break;
        case "Tm":
          tm = [numero(0), numero(1), numero(2), numero(3), numero(4), numero(5)];
          tlm = tm;
          break;
        case "T*":
          proximaLinha(0, -st.tl);
          break;
        case "Tj": {
          const s = ops[0];
          if (s instanceof Cadeia) mostrar([s.v]);
          break;
        }
        case "'": {
          proximaLinha(0, -st.tl);
          const s = ops[0];
          if (s instanceof Cadeia) mostrar([s.v]);
          break;
        }
        case '"': {
          st.tw = numero(0);
          st.tc = numero(1);
          proximaLinha(0, -st.tl);
          const s = ops[2];
          if (s instanceof Cadeia) mostrar([s.v]);
          break;
        }
        case "TJ": {
          const a = ops[0];
          if (Array.isArray(a)) {
            const itens: (string | number)[] = [];
            for (const e of a) {
              if (e instanceof Cadeia) itens.push(e.v);
              else if (typeof e === "number") itens.push(e);
            }
            mostrar(itens);
          }
          break;
        }
        case "Do": {
          const n = ops[0];
          if (!(n instanceof Nome) || nivel >= 4) break;
          const xo = res ? doc.dic(res.get("XObject")) : undefined;
          const obj = xo ? doc.deref(xo.get(n.v)) : null;
          if (obj instanceof Fluxo && doc.nome(obj.dic.get("Subtype")) === "Form") {
            const m = doc.arr(obj.dic.get("Matrix"));
            const mat = m && m.length >= 6 ? m.map((v) => doc.num(v) ?? 0) : IDENTIDADE;
            const proprios = doc.dic(obj.dic.get("Resources")) ?? res;
            try {
              this.executar(doc.texto(obj), proprios, multiplicar(mat, st.ctm), nivel + 1);
            } catch (e) {
              if (e instanceof ErroPdf && /complexo/.test(e.message)) throw e;
            }
          }
          break;
        }
        case "BI": {
          // imagem dentro do conteúdo: pula os dados até o EI
          for (;;) {
            const k = lr.proximo();
            if (k === FIM || (k instanceof Palavra && k.v === "ID")) break;
          }
          const resto = lr.s.slice(lr.p);
          const fim = /\sEI(?=[\s]|$)/.exec(resto);
          lr.p = fim ? lr.p + fim.index + fim[0].length : lr.s.length;
          break;
        }
        default:
          break;
      }
      ops = [];
    }
  }
}

// ---------------------------------------------------------------- páginas

interface DadosPagina {
  dic: Dic;
  recursos: Dic | undefined;
  caixa: number[] | undefined;
}

function listarPaginas(doc: Documento): DadosPagina[] {
  const resultado: DadosPagina[] = [];
  const vistos = new Set<Dic>();

  const visitar = (no: Obj | undefined, recursos: Dic | undefined, caixa: number[] | undefined, nivel: number) => {
    if (nivel > 40 || resultado.length >= 3000) return;
    const d = doc.dic(no);
    if (!d || vistos.has(d)) return;
    vistos.add(d);
    const r = doc.dic(d.get("Resources")) ?? recursos;
    const cx = doc.arr(d.get("MediaBox"));
    const c = cx && cx.length >= 4 ? cx.map((v) => doc.num(v) ?? 0) : caixa;
    const filhos = doc.arr(d.get("Kids"));
    if (filhos && doc.nome(d.get("Type")) !== "Page") {
      for (const k of filhos) visitar(k, r, c, nivel + 1);
    } else {
      resultado.push({ dic: d, recursos: r, caixa: c });
    }
  };

  // Raiz do documento: o último /Root do arquivo (vale para tabela clássica e para fluxo de referências).
  let raiz = -1;
  const re = /\/Root\s+(\d+)\s+\d+\s+R/g;
  for (let m = re.exec(doc.s); m; m = re.exec(doc.s)) raiz = parseInt(m[1], 10);
  if (raiz >= 0) {
    const catalogo = doc.dic(new Ref(raiz));
    if (catalogo) visitar(catalogo.get("Pages"), undefined, undefined, 0);
  }
  if (!resultado.length) {
    // sem catálogo legível: procura as páginas pelo tipo
    const re2 = /(\d+)\s+\d+\s+obj\b/g;
    const achados: number[] = [];
    for (let m = re2.exec(doc.s); m; m = re2.exec(doc.s)) achados.push(parseInt(m[1], 10));
    for (const n of achados) {
      const d = doc.dic(new Ref(n));
      if (d && doc.nome(d.get("Type")) === "Page") visitar(new Ref(n), undefined, undefined, 0);
    }
  }
  return resultado;
}

/** Lê o texto de cada página de um PDF, com a posição de cada trecho. */
export function lerPdf(bytes: Uint8Array): LeituraPdf {
  try {
    const cabeca = latin1(bytes.subarray(0, Math.min(bytes.length, 1024)));
    if (cabeca.indexOf("%PDF-") < 0) throw new ErroPdf("Esse arquivo não parece ser um PDF.");
    const doc = new Documento(bytes);
    if (/\/Encrypt\s+(\d+\s+\d+\s+R|<<)/.test(doc.s)) throw new ErroPdf("Esse PDF tem senha ou proteção e não dá para ler.");
    const paginas = listarPaginas(doc);
    if (!paginas.length) throw new ErroPdf("Não encontrei páginas nesse PDF.");

    const interprete = new Interprete(doc);
    const saida: PaginaPdf[] = [];
    paginas.forEach((pg, i) => {
      const caixa = pg.caixa ?? [0, 0, 595.276, 841.89];
      const x0 = Math.min(caixa[0], caixa[2]);
      const y0 = Math.min(caixa[1], caixa[3]);
      const conteudo = doc.deref(pg.dic.get("Contents"));
      const partes: Obj[] = Array.isArray(conteudo) ? conteudo : [pg.dic.get("Contents") ?? null];
      let txt = "";
      for (const parte of partes) {
        const f = doc.deref(parte);
        if (f instanceof Fluxo) {
          try {
            txt += doc.texto(f) + "\n";
          } catch (e) {
            if (e instanceof ErroPdf) throw e;
          }
        }
      }
      interprete.trechos = [];
      interprete.executar(txt, pg.recursos, [1, 0, 0, 1, -x0, -y0], 0);
      saida.push({
        numero: i + 1,
        largura: Math.abs(caixa[2] - caixa[0]),
        altura: Math.abs(caixa[3] - caixa[1]),
        trechos: interprete.trechos,
      });
    });
    if (!saida.some((p) => p.trechos.length)) {
      throw new ErroPdf("Não encontrei texto nesse PDF. Se ele for uma foto ou digitalização, a ferramenta não consegue ler.");
    }
    return { paginas: saida, avisos: doc.avisos };
  } catch (e) {
    if (e instanceof ErroPdf) throw e;
    throw new ErroPdf("Não consegui ler esse PDF. Tente baixar o arquivo de novo.");
  }
}

// ---------------------------------------------------------------- linhas e células

export interface Segmento {
  x: number;
  x1: number;
  y: number;
  tam: number;
  texto: string;
}

/**
 * Junta os trechos de uma página em segmentos: cada segmento é um pedaço de texto contínuo de uma linha
 * (uma célula de tabela, por exemplo). Trechos lado a lado viram um texto só, com espaço quando há folga
 * do tamanho de um espaço entre eles; uma folga maior separa células diferentes.
 */
export function agruparSegmentos(trechos: TrechoTexto[]): Segmento[] {
  const ordenados = trechos.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const linhas: TrechoTexto[][] = [];
  for (const t of ordenados) {
    const ultima = linhas[linhas.length - 1];
    if (ultima && Math.abs(ultima[0].y - t.y) <= 0.3 * Math.min(ultima[0].tam || 8, t.tam || 8)) ultima.push(t);
    else linhas.push([t]);
  }
  const segmentos: Segmento[] = [];
  for (const linha of linhas) {
    linha.sort((a, b) => a.x - b.x);
    let atual: Segmento | null = null;
    for (const t of linha) {
      const tam = t.tam || 8;
      if (atual) {
        const folga = t.x - atual.x1;
        if (folga <= 1.5 * tam) {
          const espaco = folga > 0.14 * tam && !atual.texto.endsWith(" ") && !t.texto.startsWith(" ");
          atual.texto += (espaco ? " " : "") + t.texto;
          atual.x1 = Math.max(atual.x1, t.x1);
          continue;
        }
        segmentos.push(atual);
      }
      atual = { x: t.x, x1: t.x1, y: t.y, tam, texto: t.texto };
    }
    if (atual) segmentos.push(atual);
  }
  for (const s of segmentos) s.texto = s.texto.replace(/\s+/g, " ").trim();
  return segmentos.filter((s) => s.texto);
}
