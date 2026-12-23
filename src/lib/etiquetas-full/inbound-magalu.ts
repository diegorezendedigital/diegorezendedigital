// Leitura das etiquetas de produto do Magalu Entregas (Full) em ZPL, como saem do agendamento.
// Cada ^XA…^XZ é uma unidade: uma linha do rolo com a mesma etiqueta nas duas colunas
// (vendedor, título, COD.SELLER, código de barras FULL-… e "MAGALU ENTREGAS - FULL-…").

export interface ItemMagalu {
  /** Código do produto no Full da Magalu (ex.: FULL-9901200): é o código de barras. */
  codigo: string;
  sku: string;
  titulo: string;
  vendedor: string;
  unidades: number;
}

export interface EtiquetasMagalu {
  itens: ItemMagalu[];
  avisos: string[];
}

interface Campo {
  x: number;
  y: number;
  codigo: boolean;
  dado: string;
}

/** ^FD de um Code 128 com os códigos de troca do ZPL (>: >; >5 >6 >7 >8 ...): fica só o dado. "><" vale ">". */
export function dadoCode128(d: string): string {
  return d.replace(/>(<|[0-9:;=])/g, (_m: string, c: string) => (c === "<" ? ">" : ""));
}

/** Campo com ^FH: "\C3\A7" (ou "_C3_A7") vira os bytes, lidos como UTF-8 (ou Latin-1, se não for UTF-8). */
function decodificarHex(t: string, ind: string): string {
  const bytes: number[] = [];
  let i = 0;
  while (i < t.length) {
    const hex = t.substr(i + 1, 2);
    if (t[i] === ind && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 3;
      continue;
    }
    const c = t.charCodeAt(i);
    if (c < 128) bytes.push(c);
    else new TextEncoder().encode(t[i]).forEach((b) => bytes.push(b));
    i++;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return bytes.map((b) => String.fromCharCode(b)).join("");
  }
}

function camposDoBloco(bloco: string): Campo[] {
  const campos: Campo[] = [];
  let x = 0;
  let y = 0;
  let codigo = false;
  let fh: string | null = null;
  for (const parte of bloco.split("^")) {
    const cmd = parte.slice(0, 2).toUpperCase();
    if (cmd === "FT" || cmd === "FO") {
      const [a, b] = parte.slice(2).split(",");
      x = parseInt(a, 10) || 0;
      y = parseInt(b, 10) || 0;
    } else if (cmd === "FH") fh = parte.slice(2, 3).trim() || "_";
    else if (cmd === "FD") {
      const bruto = parte.slice(2).replace(/[\r\n]+$/, "");
      campos.push({ x, y, codigo, dado: fh !== null ? decodificarHex(bruto, fh) : bruto });
    } else if (cmd === "FS") {
      codigo = false;
      fh = null;
    } else if (cmd[0] === "B" && cmd !== "BY") codigo = true;
  }
  return campos;
}

export function lerEtiquetasMagalu(texto: string): EtiquetasMagalu {
  const avisos: string[] = [];
  const limpo = texto.replace(/\uFEFF/g, "");
  const blocos = limpo
    .split(/\^XZ/i)
    .map((b) => {
      const i = b.search(/\^XA/i);
      return i >= 0 ? b.slice(i + 3) : "";
    })
    .filter((b) => b.trim());
  const porChave = new Map<string, ItemMagalu>();
  let ignorados = 0;
  for (const b of blocos) {
    const pw = parseInt((/\^PW(\d+)/i.exec(b) ?? [])[1] ?? "0", 10);
    const todos = camposDoBloco(b);
    // Duas colunas iguais: fica só a da esquerda
    const esquerda = pw > 0 ? todos.filter((c) => c.x < pw / 2) : todos;
    const campos = esquerda.length ? esquerda : todos;
    const barras = campos.find((c) => c.codigo);
    const textos = campos
      .filter((c) => !c.codigo)
      .sort((a, b2) => a.y - b2.y)
      .map((c) => c.dado.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const iSku = textos.findIndex((t) => /^COD\.?\s*SELLER/i.test(t));
    const linhaMagalu = textos.find((t) => /MAGALU ENTREGAS/i.test(t)) ?? "";
    const codigo = (barras ? dadoCode128(barras.dado) : (/(FULL-[0-9A-Z]+)/i.exec(linhaMagalu) ?? [])[1] ?? "").trim().toUpperCase();
    if (!codigo) {
      ignorados++;
      continue;
    }
    const sku = iSku >= 0 ? textos[iSku].replace(/^COD\.?\s*SELLER\s*:?\s*/i, "").trim() : "";
    const vendedor = iSku > 0 ? textos[0] : "";
    const titulo = iSku > 1 ? textos.slice(1, iSku).join(" ") : "";
    const copias = Math.max(1, parseInt((/\^PQ(\d+)/i.exec(b) ?? [])[1] ?? "1", 10) || 1);
    const chave = `${codigo}|${sku}`;
    const atual = porChave.get(chave);
    if (atual) atual.unidades += copias;
    else porChave.set(chave, { codigo, sku, titulo, vendedor, unidades: copias });
  }
  if (ignorados) avisos.push(`${ignorados} ${ignorados === 1 ? "etiqueta ficou" : "etiquetas ficaram"} de fora por não ter o código FULL-.`);
  return { itens: Array.from(porChave.values()), avisos };
}
