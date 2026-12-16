// Leitura do arquivo "Pedidos de afiliados" exportado do Seller Center da TikTok (Central de afiliados): traz, para cada pedido, o @ EXATO do
// criador e de onde veio a venda (LIVE, vídeo ou vitrine). É o jeito 100% certo de saber o criador enquanto a TikTok não liberar a permissão
// de afiliados da API. Aqui só se lê e se interpreta o arquivo (código puro, sem tela nem banco, para poder ser testado); quem grava é a rota
// /api/tiktok/criadores/importar.
//
// Como não dá para saber de antemão o nome exato das colunas (muda com o idioma e a versão do Seller Center), as colunas são achadas pelo
// título E pelo conteúdo: o número do pedido é a coluna de números longos, o criador é a coluna de @ sem espaço, o tipo é a coluna com
// LIVE/vídeo/vitrine. Se mesmo assim não ficar claro, a tela deixa a pessoa escolher as colunas.
import type { Fonte } from "@/lib/atribuicao-criador";

export type ItemImportado = { pedido: string; criador: string; fonte: Fonte };
export type Mapeamento = { linhaCabecalho: number; pedido: number; criador: number; conteudo: number }; // índices de coluna (conteudo -1 = sem coluna); linhaCabecalho -1 = sem título
export type Deteccao = { mapa: Mapeamento | null; cabecalhos: string[]; linhaCabecalho: number; confianca: "alta" | "baixa"; avisos: string[] };
export type Extracao = { itens: ItemImportado[]; linhas: number; ignoradas: number; conflitos: number; cortados: boolean; avisos: string[] }; // cortados: o Excel arredondou os números dos pedidos (não dá para importar)

const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const celula = (v: unknown) => String(v ?? "").trim();

// ---------- CSV ----------

// Lê um CSV (vírgula, ponto e vírgula ou tab; aspas; quebra de linha dentro de aspas; BOM). Não converte nada: tudo continua texto, para o
// número do pedido (18-19 dígitos) não perder precisão.
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, "");
  // Separador: o que mais aparece fora de aspas nas primeiras linhas
  const cont: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let dentro = false;
  let linhasVistas = 0;
  for (let i = 0; i < t.length && linhasVistas < 5; i++) {
    const ch = t[i];
    if (ch === '"') dentro = !dentro;
    else if (!dentro && ch in cont) cont[ch]++;
    else if (!dentro && ch === "\n") linhasVistas++;
  }
  const sep = Object.entries(cont).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(cont).sort((a, b) => b[1] - a[1])[0][0] : ",";

  const saida: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  dentro = false;
  const fechaCampo = () => {
    linha.push(campo);
    campo = "";
  };
  const fechaLinha = () => {
    fechaCampo();
    if (linha.some((c) => c.trim() !== "")) saida.push(linha);
    linha = [];
  };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (dentro) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else dentro = false;
      } else campo += ch;
    } else if (ch === '"') dentro = true;
    else if (ch === sep) fechaCampo();
    else if (ch === "\n") fechaLinha();
    else if (ch === "\r") {
      if (t[i + 1] === "\n") i++;
      fechaLinha();
    } else campo += ch;
  }
  if (campo !== "" || linha.length) fechaLinha();
  return saida;
}

// ---------- Planilha (xlsx) ----------

// Folha do SheetJS (só o que é preciso: "!ref" e as células com tipo t e valor v). Lê célula por célula para o número do pedido sair como
// TEXTO quando o arquivo guarda como texto; se o Excel guardou como número de 18 dígitos, a precisão já foi perdida no próprio arquivo.
type Celula = { t?: string; v?: unknown; w?: string };
export type Folha = Record<string, unknown> & { "!ref"?: string };

const letrasParaColuna = (l: string) => l.split("").reduce((a, c) => a * 26 + (c.charCodeAt(0) - 64), 0) - 1;
const colunaParaLetras = (c: number) => {
  let s = "";
  for (let x = c + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

export function lerFolha(folha: Folha): { linhas: string[][]; precisaoPerdida: number } {
  const ref = String(folha["!ref"] ?? "");
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref) ?? /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return { linhas: [], precisaoPerdida: 0 };
  const c0 = letrasParaColuna(m[1]);
  const r0 = Number(m[2]) - 1;
  const c1 = m[3] ? letrasParaColuna(m[3]) : c0;
  const r1 = m[4] ? Number(m[4]) - 1 : r0;
  const linhas: string[][] = [];
  let precisaoPerdida = 0;
  for (let r = r0; r <= Math.min(r1, r0 + 60_000); r++) {
    const linha: string[] = [];
    for (let c = c0; c <= Math.min(c1, c0 + 60); c++) {
      const cel = folha[`${colunaParaLetras(c)}${r + 1}`] as Celula | undefined;
      if (!cel || cel.v === undefined || cel.v === null) {
        linha.push("");
        continue;
      }
      if (cel.t === "n" && typeof cel.v === "number") {
        // Número grande: o Excel só guarda 15 dígitos certos. Mostra inteiro (sem notação científica) e avisa.
        if (Math.abs(cel.v) >= 1e15) precisaoPerdida++;
        linha.push(Number.isInteger(cel.v) && Math.abs(cel.v) < 1e21 ? BigInt(cel.v).toString() : String(cel.v));
      } else linha.push(String(cel.v));
    }
    linhas.push(linha);
  }
  return { linhas, precisaoPerdida };
}

// ---------- Que coluna é qual ----------

const NOTACAO = /^\d(\.\d+)?e\+?\d+$/i; // 5.78123456789012E+17: o Excel cortou os dígitos do pedido
const ehPedido = (v: string) => /^\d{12,24}$/.test(v.replace(/\s/g, ""));
const ehPedidoOuNotacao = (v: string) => ehPedido(v) || NOTACAO.test(v.replace(/\s/g, ""));
const ehArroba = (v: string) => /^@?[\p{L}\p{N}._-]{2,50}$/u.test(v) && !/^\d+$/.test(v.replace(/^@/, ""));
const ehConteudo = (v: string) => {
  const s = norm(v);
  return !!s && s.length <= 30 && /^(live|pre live|video|short video|vid|shop|showcase|vitrine|store|loja|product card|link|linkshare|promotion page|ao vivo|video curto|tiktok shop|shop tab|affiliate link)$/.test(s);
};

// Palavras que, no título, mostram que NÃO é a coluna do número do pedido
const NAO_PEDIDO = /\b(status|date|time|data|hora|amount|valor|price|preco|sku|product|produto|commission|comissao|rate|taxa|item|quantity|quantidade|creator|criador|content|conteudo|video|live)\b/;

function pontosPedido(cab: string): number {
  const s = norm(cab);
  if (!s || NAO_PEDIDO.test(s)) return 0;
  if (/\b(order|pedido)\b/.test(s) && /\b(id|number|no|numero|n|codigo|code)\b/.test(s)) return 4;
  if (/^(order|pedido|orders|pedidos)$/.test(s)) return 3;
  return /\border\b|\bpedido\b/.test(s) ? 2 : 0;
}
function pontosCriador(cab: string): number {
  const s = norm(cab);
  if (!s || /\b(commission|comissao|rate|taxa|amount|valor|status|date|data|time|hora|product|produto|order|pedido|sku|content|conteudo)\b/.test(s)) return 0;
  const dono = /\b(creator|criador|affiliate|afiliado|influencer|influenciador|partner|parceiro)\b/.test(s);
  const usuario = /\b(username|user name|usuario|handle|unique id|tiktok id|account|conta|nickname|apelido)\b/.test(s) || /nome de usuario|user id/.test(s);
  const nome = /\b(name|nome)\b/.test(s);
  if (dono && usuario) return /nickname|apelido/.test(s) ? 3 : 5;
  if (dono && nome) return 3;
  if (dono) return 2;
  return usuario ? 1 : 0;
}
function pontosConteudo(cab: string): number {
  const s = norm(cab);
  if (!s) return 0;
  if (/\b(content|conteudo)\b/.test(s) && /\b(type|tipo|format|formato|source|origem)\b/.test(s)) return 5;
  if (/\b(content|conteudo)\b/.test(s) && !/\b(id|link|url|title|titulo)\b/.test(s)) return 3;
  if (/^(source|origem|channel|canal|tipo|type|formato|format|traffic source|fonte)$/.test(s)) return 2;
  return 0;
}

// Títulos de colunas que são outra coisa (status, data, valor...): não valem como "criador" nem "tipo" só porque o conteúdo parece
const OUTROS = /\b(status|state|estado|date|time|data|hora|amount|valor|price|preco|sku|product|produto|item|quantity|quantidade|commission|comissao|rate|taxa|tax|region|regiao|country|pais|shop|loja|currency|moeda|payment|pagamento|settlement|total)\b/;

const colunas = (linhas: string[][]) => linhas.reduce((m, l) => Math.max(m, l.length), 0);

// Quanto das células de uma coluna (nas linhas de dados) passa no teste
function taxa(linhas: string[][], col: number, teste: (v: string) => boolean): number {
  let cheias = 0;
  let boas = 0;
  for (const l of linhas) {
    const v = celula(l[col]);
    if (!v) continue;
    cheias++;
    if (teste(v)) boas++;
  }
  return cheias === 0 ? 0 : boas / cheias;
}

// Acha a linha de títulos (entre as 15 primeiras) e as colunas do pedido, do criador e do tipo de conteúdo
export function detectar(linhas: string[][]): Deteccao {
  const avisos: string[] = [];
  const vazio: Deteccao = { mapa: null, cabecalhos: [], linhaCabecalho: -1, confianca: "baixa", avisos: ["O arquivo está vazio."] };
  if (!linhas.length) return vazio;
  const ncol = colunas(linhas);

  // Linha de títulos = a que mais parece título (pelo menos 2 colunas reconhecidas) nas primeiras linhas
  let cab = -1;
  let melhor = 1;
  for (let i = 0; i < Math.min(15, linhas.length); i++) {
    const l = linhas[i];
    const pts = [pontosPedido, pontosCriador, pontosConteudo].reduce((t, f) => t + (l.some((c) => f(c) > 0) ? 1 : 0), 0);
    if (pts > melhor || (pts === melhor && cab < 0 && pts >= 2)) {
      melhor = pts;
      cab = i;
    }
  }
  // Títulos que não reconheço: se a 1ª linha não tem número de pedido e a 2ª tem, a 1ª é a linha de títulos
  if (cab < 0 && linhas.length >= 2 && !linhas[0].some((c) => ehPedidoOuNotacao(celula(c))) && linhas[1].some((c) => ehPedidoOuNotacao(celula(c)))) cab = 0;
  const titulos = cab >= 0 ? linhas[cab].map(celula) : Array.from({ length: ncol }, (_, i) => `Coluna ${colunaParaLetras(i)}`);
  const dados = linhas.slice(cab + 1).slice(0, 400);
  if (!dados.length) return { ...vazio, cabecalhos: titulos, avisos: ["O arquivo só tem a linha de títulos, sem pedidos."] };

  const escolher = (pontos: (t: string) => number, teste: (v: string) => boolean, exclui: number[], minimo: number): number => {
    // 1º pelo título (a mais pontuada que também tem algum conteúdo do tipo certo); 2º só pelo conteúdo (aí exige quase todas as linhas)
    const porTitulo = titulos
      .map((t, i) => ({ i, p: cab >= 0 ? pontos(t) : 0, q: taxa(dados, i, teste) }))
      .filter((x) => x.p > 0 && !exclui.includes(x.i) && x.q >= minimo)
      .sort((a, b) => b.p - a.p || b.q - a.q || a.i - b.i);
    if (porTitulo.length) return porTitulo[0].i;
    const porConteudo = Array.from({ length: ncol }, (_, i) => ({ i, q: taxa(dados, i, teste) }))
      .filter((x) => !exclui.includes(x.i) && x.q >= 0.8 && !(cab >= 0 && OUTROS.test(norm(titulos[x.i]))))
      .sort((a, b) => b.q - a.q || a.i - b.i);
    return porConteudo.length ? porConteudo[0].i : -1;
  };

  const pedido = escolher(pontosPedido, ehPedidoOuNotacao, [], 0.5);
  const criador = escolher(pontosCriador, ehArroba, pedido >= 0 ? [pedido] : [], 0.3);
  const conteudo = escolher(pontosConteudo, ehConteudo, [pedido, criador].filter((x) => x >= 0), 0.3);

  const notacao = pedido < 0 ? false : taxa(dados, pedido, (v) => NOTACAO.test(v.replace(/\s/g, ""))) > 0.3;
  if (notacao) avisos.push("Os números dos pedidos estão em notação científica (o Excel cortou os dígitos). Exporte de novo em CSV, ou formate a coluna do pedido como texto.");
  if (pedido < 0) avisos.push("Não achei a coluna do número do pedido.");
  if (criador < 0) avisos.push("Não achei a coluna do @ do criador.");
  if (pedido < 0 || criador < 0) return { mapa: null, cabecalhos: titulos, linhaCabecalho: cab, confianca: "baixa", avisos };
  // Alta confiança: as duas colunas foram achadas pelo título; senão a tela mostra as colunas escolhidas para a pessoa conferir
  const alta = cab >= 0 && pontosPedido(titulos[pedido]) > 0 && pontosCriador(titulos[criador]) > 0;
  return { mapa: { linhaCabecalho: cab, pedido, criador, conteudo }, cabecalhos: titulos, linhaCabecalho: cab, confianca: alta ? "alta" : "baixa", avisos };
}

// ---------- Ler os pedidos ----------

export function fonteDoTexto(t: string): Fonte {
  const s = norm(t);
  if (!s) return "";
  if (/\blive\b|ao vivo/.test(s)) return "live";
  if (/video|clip/.test(s)) return "video";
  if (/\bshop\b|showcase|vitrine|store|loja|product card/.test(s)) return "vitrine";
  return ""; // link compartilhado, página de promoção... a TikTok não diz onde foi
}

export function extrair(linhas: string[][], mapa: Mapeamento): Extracao {
  const avisos: string[] = [];
  const dados = linhas.slice(mapa.linhaCabecalho + 1);
  const porPedido = new Map<string, { criador: string; fontes: Set<Fonte>; conflito: boolean }>();
  let ignoradas = 0;
  let notacao = 0;
  for (const l of dados) {
    const idBruto = celula(l[mapa.pedido]).replace(/\s/g, "");
    const arroba = celula(l[mapa.criador]).replace(/^@+/, "");
    if (!idBruto && !arroba) continue; // linha em branco
    if (NOTACAO.test(idBruto)) {
      notacao++;
      continue;
    }
    if (!/^\d{10,24}$/.test(idBruto) || !arroba || !ehArroba(arroba)) {
      ignoradas++;
      continue;
    }
    const fonte = mapa.conteudo >= 0 ? fonteDoTexto(celula(l[mapa.conteudo])) : "";
    const e = porPedido.get(idBruto);
    if (!e) porPedido.set(idBruto, { criador: arroba, fontes: new Set([fonte]), conflito: false });
    else if (e.criador.toLowerCase() !== arroba.toLowerCase()) e.conflito = true;
    else e.fontes.add(fonte);
  }
  const itens: ItemImportado[] = [];
  let conflitos = 0;
  for (const [pedido, e] of Array.from(porPedido.entries())) {
    if (e.conflito) {
      conflitos++; // mais de um criador no mesmo pedido: não escolhe um (deixa como está)
      continue;
    }
    itens.push({ pedido, criador: e.criador, fonte: e.fontes.size === 1 ? Array.from(e.fontes)[0] : "" });
  }
  // O Excel guarda só 15 dígitos certos: pedido de 18 dígitos vira 578123456789012000. Se a maioria termina em 000, o arquivo foi arredondado.
  const arredondados = itens.filter((i) => i.pedido.length >= 16 && i.pedido.endsWith("000")).length;
  const cortados = notacao > 0 || (itens.length >= 10 && arredondados / itens.length > 0.1);
  if (cortados) avisos.push("Os números dos pedidos foram cortados pelo Excel (viram 5,78E+17 ou terminam em 000). Exporte de novo do Seller Center em CSV e não abra no Excel antes de importar.");
  else if (notacao) avisos.push(`${notacao} linha(s) com o número do pedido em notação científica foram ignoradas (o Excel cortou os dígitos). Exporte em CSV.`);
  if (conflitos) avisos.push(`${conflitos} pedido(s) com mais de um criador no arquivo foram ignorados.`);
  if (ignoradas) avisos.push(`${ignoradas} linha(s) sem pedido ou sem @ válido foram ignoradas.`);
  return { itens, linhas: dados.length, ignoradas, conflitos, cortados, avisos };
}

// Quantos criadores diferentes e quantos pedidos por origem (para mostrar antes de importar)
export function resumo(itens: ItemImportado[]) {
  const criadores = new Set(itens.map((i) => i.criador.toLowerCase()));
  const porFonte = { live: 0, video: 0, vitrine: 0, sem: 0 };
  for (const i of itens) porFonte[i.fonte || "sem"]++;
  return { pedidos: itens.length, criadores: criadores.size, ...porFonte };
}
