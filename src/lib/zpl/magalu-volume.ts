// Etiqueta de volume do Full da Magalu refeita em 100 × 150 mm, em pé e sem girar.
// O ZPL da Magalu é deitado, de 100 × 56 mm (^PW799, sem ^LL): o CD no alto à esquerda, o tipo (FULFILLMENT)
// à direita, uma linha, o vendedor e o Code 128 do volume (agendamento-volume-total).
// Aqui entram os mesmos textos e o mesmo código de barras (mesmo conteúdo e mesmos códigos de início do ZPL),
// maiores, numa etiqueta de 800 × 1200 pontos (8 pontos/mm). Etiqueta em outro formato passa sem mudança.
import { codificarCode128 } from "./codigos";

type Texto = { x: number; y: number; dado: string; fh: string };

const LARG = 800; // 100 mm
const UTIL = 720; // 90 mm de área útil na largura

function ultimaPosicao(pedaco: string): { tipo: string; x: number; y: number } | null {
  const re = /\^F([OT])(\d+),(\d+)/g;
  let m: RegExpExecArray | null;
  let ultima: { tipo: string; x: number; y: number } | null = null;
  while ((m = re.exec(pedaco))) ultima = { tipo: m[1], x: Number(m[2]), y: Number(m[3]) };
  return ultima;
}

function marcadorFH(pedaco: string): string {
  const m = /\^FH(.?)/.exec(pedaco);
  if (!m) return "";
  return m[1] && m[1] !== "^" ? m[1] : "_";
}

// Tamanho da fonte para o texto caber na área útil (fonte 0, largura média de ~0,62 da largura pedida).
function fonte(texto: string, maxLargura: number): { h: number; w: number } {
  const n = Math.max(1, texto.length);
  const w = Math.max(30, Math.min(maxLargura, Math.floor(UTIL / (n * 0.62))));
  return { w, h: Math.round(w * 1.08) };
}

function campoCentral(t: Texto, y: number, maxLargura: number): string {
  const f = fonte(t.dado, maxLargura);
  return `^FO0,${y}^FB${LARG},1,0,C^A0N,${f.h},${f.w}${t.fh ? "^FH" + t.fh : ""}^FD${t.dado}^FS`;
}

/** Refaz uma etiqueta (^XA…^XZ) de volume da Magalu em 100 × 150 mm. Devolve null se não for desse formato. */
function refazer(et: string): string | null {
  const pw = /\^PW(\d+)/.exec(et);
  if (!pw || Math.abs(Number(pw[1]) - LARG) > 20) return null;
  const ll = /\^LL(\d+)/.exec(et);
  if (ll && Number(ll[1]) > 600) return null;
  if (/\^GF|\^XG|\^IM|\^FR/.test(et)) return null;
  const codigos = et.match(/\^B(?!Y)[0-9A-Z]/g) || [];
  if (codigos.length !== 1 || codigos[0] !== "^BC") return null;

  let alturaBY = 10;
  let linhaY = -1;
  let barra: { dado: string; base: number } | null = null;
  const textos: Texto[] = [];
  for (const pedaco of et.split("^FS")) {
    const by = /\^BY(\d*),?([\d.]*),?(\d*)/.exec(pedaco);
    if (by && by[3]) alturaBY = Number(by[3]);
    const pos = ultimaPosicao(pedaco);
    const gb = /\^GB(\d+),(\d+),(\d+)/.exec(pedaco);
    const fd = pedaco.indexOf("^FD");
    if (gb && pos) {
      if (Number(gb[1]) >= 500 && Number(gb[2]) <= 10 && linhaY < 0) linhaY = pos.y;
      continue;
    }
    if (!pos || fd < 0) continue;
    const dado = pedaco.slice(fd + 3).replace(/[\r\n]+$/, "");
    if (/\^BC/.test(pedaco)) {
      if (/\^FH/.test(pedaco)) return null;
      const bc = /\^BC([NRIB])?,?(\d*)/.exec(pedaco);
      const altura = bc && bc[2] ? Number(bc[2]) : alturaBY;
      barra = { dado, base: pos.tipo === "T" ? pos.y : pos.y + altura };
      continue;
    }
    if (dado.trim()) textos.push({ x: pos.x, y: pos.y, dado, fh: marcadorFH(pedaco) });
  }
  if (!barra || linhaY < 0) return null;
  const b = barra;
  const cabecalho = textos.filter((t) => t.y < linhaY).sort((a, c) => a.x - c.x);
  const vendedor = textos.filter((t) => t.y >= linhaY && t.y <= b.base).sort((a, c) => a.y - c.y || a.x - c.x);
  const extras = textos.filter((t) => t.y > b.base).sort((a, c) => a.y - c.y || a.x - c.x);
  if (cabecalho.length === 0 || cabecalho.length > 2 || vendedor.length !== 1 || extras.length > 2) return null;

  const linear = codificarCode128(b.dado, false);
  const modulos = linear.corridas.reduce((s, v) => s + v, 0);
  let modulo = 4;
  while (modulo > 1 && modulos * modulo > UTIL) modulo--;
  if (modulos * modulo > LARG) return null;
  const xBarra = Math.round((LARG - modulos * modulo) / 2);

  const cfg = (et.match(/\^CI\d+/g) || []).slice(-1).join("");
  const pq = (/\^PQ[^\^]*/.exec(et) || [""])[0];
  const numero: Texto = { x: 0, y: 0, dado: linear.texto, fh: "" };
  const partes = [
    "^XA",
    cfg,
    `^PW${LARG}`,
    "^LL1200",
    campoCentral(cabecalho[0], 110, 140),
    cabecalho[1] ? campoCentral(cabecalho[1], 300, 76) : "",
    "^FO40,415^GB720,0,4^FS",
    campoCentral(vendedor[0], 455, 72),
    `^FO${xBarra},585^BY${modulo},3^BCN,320,N,N,N^FD${b.dado}^FS`,
    linear.texto.indexOf("^") < 0 && linear.texto.indexOf("~") < 0 ? campoCentral(numero, 945, 96) : "",
    ...extras.map((t, i) => campoCentral(t, 1085 + i * 56, 44)),
    pq,
    "^XZ",
  ];
  return partes.filter(Boolean).join("\n");
}

/** Refaz as etiquetas de volume da Magalu do arquivo em 100 × 150 mm; as que não forem desse formato ficam como estão. */
export function volumeMagalu100x150(texto: string): { texto: string; refeitas: number; total: number } {
  let refeitas = 0;
  let total = 0;
  const saida = texto.replace(/\^XA[\s\S]*?\^XZ/g, (et) => {
    total++;
    const nova = refazer(et);
    if (!nova) return et;
    refeitas++;
    return nova;
  });
  return { texto: saida, refeitas, total };
}
