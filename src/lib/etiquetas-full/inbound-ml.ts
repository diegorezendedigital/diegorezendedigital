// Leitura da "Lista de produtos e instruções de preparação" do inbound do Mercado Livre Full (PDF).
// A lista é uma tabela: PRODUTO (Código ML, Código universal, SKU e título), UNIDADES, IDENTIFICAÇÃO e INSTRUÇÕES.
// O PDF não traz a tabela marcada, então as linhas são remontadas pela posição do texto na página.

import { agruparSegmentos, lerPdf, type Segmento } from "@/lib/pdf-leitura";

export type Identificacao = "etiqueta" | "universal" | "outra";

export interface ItemInbound {
  codigoMl: string;
  codigoUniversal: string;
  sku: string;
  titulo: string;
  /** null quando o PDF não trouxe a quantidade. */
  unidades: number | null;
  /** O que a coluna Identificação pede: etiqueta do Mercado Livre ou só o código universal da embalagem. */
  identificacao: Identificacao;
  identificacaoTexto: string;
}

export interface Inbound {
  /** Número do frete (inbound), quando aparece no PDF. */
  frete: string;
  produtosNoCabecalho: number | null;
  unidadesNoCabecalho: number | null;
  itens: ItemInbound[];
  avisos: string[];
}

interface Colunas {
  produto: number;
  unidades: number;
  identificacao: number;
  instrucoes: number | null;
}

const ROTULO_ML = /C[óo]digo\s*ML\s*:/i;
const ROTULOS = /(C[óo]digo\s*ML|C[óo]digo\s*universal|SKU)\s*:/gi;

export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

/** Junta as linhas de um texto quebrado. Hífen colado no fim da linha (SKU "K-" e "123") não leva espaço. */
function juntarLinhas(linhas: string[]): string {
  let r = "";
  for (const l of linhas) {
    if (!r) r = l;
    else r += (/\S-$/.test(r) ? "" : " ") + l;
  }
  return r.replace(/\s+/g, " ").trim();
}

function inteiro(texto: string): number | null {
  const limpo = texto.replace(/\./g, "").replace(/,/g, "");
  return /^\d{1,7}$/.test(limpo) ? parseInt(limpo, 10) : null;
}

function acharColunas(paginas: Segmento[][]): Colunas | null {
  for (const segs of paginas) {
    let produto: number | null = null;
    let unidades: number | null = null;
    let identificacao: number | null = null;
    let instrucoes: number | null = null;
    for (const s of segs) {
      const n = normalizar(s.texto);
      if (produto === null && /^(PRODUTOS?|PRODUCTOS?|PRODUCTS?)$/.test(n)) produto = s.x;
      else if (unidades === null && /^(UNIDADES|UNIDAD|UNITS)$/.test(n)) unidades = s.x;
      else if (identificacao === null && /^IDENTIFI/.test(n)) identificacao = s.x;
      else if (instrucoes === null && /^(INSTRU|PREPARATION|INSTRUCTIONS)/.test(n)) instrucoes = s.x;
    }
    if (produto !== null && unidades !== null && identificacao !== null) return { produto, unidades, identificacao, instrucoes };
  }
  return null;
}

/** Sem o cabeçalho da tabela, deduz as colunas pelo número de unidades e pelo texto da identificação. */
function deduzirColunas(paginas: Segmento[][]): Colunas | null {
  const contagem = new Map<number, number>();
  for (const segs of paginas) {
    for (const s of segs) {
      if (/^\d{1,5}$/.test(s.texto) && s.x > 120) {
        const k = Math.round(s.x);
        contagem.set(k, (contagem.get(k) ?? 0) + 1);
      }
    }
  }
  let unidades = -1;
  let melhor = 0;
  contagem.forEach((n, x) => {
    if (n > melhor) {
      melhor = n;
      unidades = x;
    }
  });
  if (unidades < 0) return null;
  let identificacao = Infinity;
  for (const segs of paginas) {
    for (const s of segs) {
      if (s.x > unidades + 10 && /ETIQUET|UNIVERSAL|LABEL/.test(normalizar(s.texto))) identificacao = Math.min(identificacao, s.x);
    }
  }
  if (!isFinite(identificacao)) return null;
  let produto = Infinity;
  for (const segs of paginas) for (const s of segs) if (ROTULO_ML.test(s.texto)) produto = Math.min(produto, s.x);
  return { produto: isFinite(produto) ? produto : 0, unidades, identificacao, instrucoes: null };
}

function classificar(texto: string): Identificacao {
  const n = normalizar(texto);
  if (/ETIQUET|LABEL/.test(n)) return "etiqueta";
  if (/UNIVERSAL/.test(n)) return "universal";
  return "outra";
}

/** Separa "Código ML: X Código universal: Y SKU: Z" em campos, em qualquer ordem. */
function lerCampos(meta: string): { ml: string; universal: string; sku: string } {
  const marcas: { rotulo: string; ini: number; fim: number }[] = [];
  ROTULOS.lastIndex = 0;
  for (let m = ROTULOS.exec(meta); m; m = ROTULOS.exec(meta)) {
    marcas.push({ rotulo: normalizar(m[1]).replace(/\s+/g, ""), ini: m.index, fim: ROTULOS.lastIndex });
  }
  const valor = (nome: string): string => {
    const i = marcas.findIndex((m) => m.rotulo === nome);
    if (i < 0) return "";
    const fim = i + 1 < marcas.length ? marcas[i + 1].ini : meta.length;
    return meta.slice(marcas[i].fim, fim).trim();
  };
  const universal = valor("CODIGOUNIVERSAL").replace(/\s+/g, "");
  return {
    ml: valor("CODIGOML").replace(/\s+/g, ""),
    universal: /^\d{6,14}$/.test(universal) ? universal : "",
    sku: valor("SKU"),
  };
}

function lerLinha(
  produto: Segmento[],
  unidades: Segmento[],
  identificacao: Segmento[],
): ItemInbound | null {
  const linhas = produto.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  // corta o que estiver muito abaixo (rodapé da página, por exemplo)
  const folgas = linhas.slice(1).map((l, i) => linhas[i].y - l.y).filter((g) => g > 1);
  const passo = folgas.length ? Math.min(...folgas) : 9;
  const ate = linhas.findIndex((l, i) => i > 0 && linhas[i - 1].y - l.y > 3 * passo);
  const util = ate > 0 ? linhas.slice(0, ate) : linhas;
  if (!util.length) return null;

  let iSku = -1;
  util.forEach((l, i) => {
    if (/\bSKU\s*:/i.test(l.texto)) iSku = i;
  });
  const folgaGrande = (i: number) => util[i - 1].y - util[i].y > passo * 1.15;
  let inicioTitulo = iSku >= 0 ? iSku + 1 : Math.min(util.length, 2);
  if (iSku >= 0 && inicioTitulo < util.length && !folgaGrande(inicioTitulo)) {
    for (let i = inicioTitulo + 1; i < util.length; i++) {
      if (folgaGrande(i)) {
        inicioTitulo = i;
        break;
      }
    }
  }
  const meta = juntarLinhas(util.slice(0, inicioTitulo).map((l) => l.texto));
  const campos = lerCampos(meta);
  if (!campos.ml) return null;
  const titulo = juntarLinhas(util.slice(inicioTitulo).map((l) => l.texto));

  let qtd: number | null = null;
  for (const u of unidades.slice().sort((a, b) => b.y - a.y)) {
    const n = inteiro(u.texto);
    if (n !== null) {
      qtd = n;
      break;
    }
  }
  const idTexto = identificacao
    .slice()
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .map((s) => s.texto)
    .join(" ");
  return {
    codigoMl: campos.ml,
    codigoUniversal: campos.universal,
    sku: campos.sku,
    titulo,
    unidades: qtd,
    identificacao: classificar(idTexto),
    identificacaoTexto: idTexto,
  };
}

export function lerInbound(bytes: Uint8Array, nomeArquivo = ""): Inbound {
  const { paginas, avisos: avisosPdf } = lerPdf(bytes);
  const porPagina = paginas.map((p) => agruparSegmentos(p.trechos));
  const avisos: string[] = [...avisosPdf];

  let frete = "";
  let produtosNoCabecalho: number | null = null;
  let unidadesNoCabecalho: number | null = null;
  for (const segs of porPagina) {
    for (const s of segs) {
      if (!frete) {
        const m = /(?:frete|env[ií]o|shipment|inbound)\s*#\s*(\d+)/i.exec(s.texto);
        if (m) frete = m[1];
      }
      if (produtosNoCabecalho === null && s.texto.indexOf("|") >= 0) {
        const m = /(\d[\d.]*)\s*\|\s*[^\d|]*?(\d[\d.]*)\s*$/.exec(s.texto);
        if (m) {
          produtosNoCabecalho = inteiro(m[1]);
          unidadesNoCabecalho = inteiro(m[2]);
        }
      }
    }
  }
  if (!frete) {
    const m = /(\d{6,})/.exec(nomeArquivo);
    if (m) frete = m[1];
  }

  const colunas = acharColunas(porPagina) ?? deduzirColunas(porPagina);
  if (!colunas) avisos.push("Não encontrei o cabeçalho da tabela. Confira as quantidades e a identificação de cada produto.");

  const itens: ItemInbound[] = [];
  porPagina.forEach((segs) => {
    const ancoras = segs.filter((s) => ROTULO_ML.test(s.texto)).sort((a, b) => b.y - a.y);
    ancoras.forEach((a, k) => {
      const folga = 1.0 * a.tam;
      const topo = a.y + folga;
      const proxima = ancoras[k + 1];
      const base = proxima ? proxima.y + folga : a.y - 90;
      const dentro = segs.filter((s) => s.y <= topo && s.y > base);
      const xUni = colunas ? colunas.unidades - 2 : Infinity;
      const xId = colunas ? colunas.identificacao - 2 : Infinity;
      const xFim = colunas ? (colunas.instrucoes ?? colunas.identificacao + 200) - 2 : Infinity;
      const produto = dentro.filter((s) => s.x < xUni);
      const unidades = dentro.filter((s) => s.x >= xUni && s.x < xId);
      const identificacao = dentro.filter((s) => s.x >= xId && s.x < xFim);
      const item = lerLinha(produto, unidades, identificacao);
      if (item) itens.push(item);
    });
  });

  if (!itens.length) avisos.push("Não encontrei produtos nesse PDF. Ele precisa ser a \"Lista de produtos e instruções de preparação\" do inbound do Full.");
  else {
    const soma = itens.reduce((t, i) => t + (i.unidades ?? 0), 0);
    if (produtosNoCabecalho !== null && produtosNoCabecalho !== itens.length) {
      avisos.push(`O PDF diz ${produtosNoCabecalho} produtos, mas encontrei ${itens.length}. Confira a lista.`);
    }
    if (unidadesNoCabecalho !== null && itens.every((i) => i.unidades !== null) && soma !== unidadesNoCabecalho) {
      avisos.push(`O PDF diz ${unidadesNoCabecalho} unidades no total, mas a soma das linhas deu ${soma}. Confira as quantidades.`);
    }
    if (itens.some((i) => i.unidades === null)) avisos.push("Alguns produtos ficaram sem quantidade. Preencha na tabela.");
  }
  return { frete, produtosNoCabecalho, unidadesNoCabecalho, itens, avisos };
}
