// Criador (@) de uma venda de afiliado, como fica guardado em sales.affiliate_handle (texto):
//   "@fulano"              identificado com certeza
//   "~@fulano"             provável (um só candidato)
//   "~@fulano|@outro"      provável: candidatos, o mais provável primeiro
// Sem nova coluna no banco: quem lê usa lerCriador(); quem grava usa textoCriador().

export type CriadorVenda = { principal: string; provavel: boolean; candidatos: string[] };

const limpa = (h: string) => h.trim().replace(/^[~@\s]+/, "");

export function lerCriador(bruto: unknown): CriadorVenda | null {
  const t = String(bruto ?? "").trim();
  if (!t) return null;
  const provavel = t.startsWith("~");
  const candidatos = t
    .replace(/^~/, "")
    .split("|")
    .map(limpa)
    .filter(Boolean);
  return candidatos.length ? { principal: candidatos[0], provavel, candidatos } : null;
}

export function textoCriador(handles: string[], certo: boolean): string {
  const lista = Array.from(new Set(handles.map(limpa).filter(Boolean)))
    .slice(0, 6)
    .map((h) => `@${h}`);
  if (!lista.length) return "";
  return certo && lista.length === 1 ? lista[0] : `~${lista.join("|")}`;
}

export const arroba = (h: string) => `@${limpa(h)}`;

// Como mostrar na tela: "@fulano" ou "provável @a ou @b"
export function rotuloCriador(bruto: unknown): string {
  const c = lerCriador(bruto);
  if (!c) return "";
  if (!c.provavel) return arroba(c.principal);
  return `provável ${c.candidatos.map(arroba).join(" ou ")}`;
}

// ---------- Como a venda de afiliado aparece na lista de Pedidos ----------

export const ORIGENS_VENDA: Record<string, string> = { live: "LIVE", video: "Vídeo", vitrine: "Vitrine", anuncio: "Anúncio", afiliado: "Afiliado", amostra: "Amostra" };

export type SituacaoAfiliado = {
  tom: string; // cor da etiqueta: live | video | vitrine | anuncio | afiliado | amostra | outro ("" = venda sem afiliado)
  origem: string; // texto da etiqueta ("LIVE", "Vídeo", "Afiliado"...) ou "" quando a venda não é de afiliado
  criador: string; // texto curto: "@fulano", "provável @a +1" ou "sem @" ("" quando não vale mostrar)
  criadorTipo: "certo" | "provavel" | "sem" | "";
  criadorCompleto: string; // "@fulano", "provável @a ou @b" ou "não identificado"
};

type VendaAfiliado = { mp?: string; origem: string; afiliado: number; criador: string };

// O que a lista de pedidos mostra de uma venda: de onde veio (LIVE, vídeo, vitrine ou só "Afiliado", quando a TikTok não diz) e quem é o
// criador. Venda da TikTok com comissão de afiliado e nenhum @ gravado aparece como "sem @", para ninguém achar que o dado sumiu.
export function situacaoAfiliado(v: VendaAfiliado): SituacaoAfiliado {
  const c = lerCriador(v.criador);
  const amostra = v.origem === "amostra";
  const comAfiliado = v.afiliado > 0 || !!c || v.origem === "live" || v.origem === "video" || v.origem === "vitrine" || v.origem === "afiliado";
  const tom = ORIGENS_VENDA[v.origem] ? v.origem : v.origem ? "outro" : comAfiliado ? "afiliado" : "";
  const origem = tom === "outro" ? v.origem : tom ? ORIGENS_VENDA[tom] : "";
  if (c) {
    const mais = c.candidatos.length > 1 ? ` +${c.candidatos.length - 1}` : "";
    return c.provavel
      ? { tom, origem, criador: `provável @${c.principal}${mais}`, criadorTipo: "provavel", criadorCompleto: rotuloCriador(v.criador) }
      : { tom, origem, criador: `@${c.principal}`, criadorTipo: "certo", criadorCompleto: `@${c.principal}` };
  }
  const semArroba = v.mp === "tiktok_shop" && comAfiliado && !amostra && v.origem !== "anuncio";
  return { tom, origem, criador: semArroba ? "sem @" : "", criadorTipo: semArroba ? "sem" : "", criadorCompleto: semArroba ? "não identificado" : "" };
}

// Origem de um pedido com vários itens: a mais específica (LIVE, vídeo, vitrine) vale mais que o "Afiliado" genérico
export function origemDoGrupo(origens: string[]): string {
  return origens.find((o) => o && o !== "afiliado" && o !== "amostra") ?? origens.find(Boolean) ?? "";
}

// Dia (AAAA-MM-DD) no fuso de Brasília de uma data ISO
export function diaBrasilia(iso: string): string {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t - 3 * 3600_000).toISOString().slice(0, 10) : "";
}

// Dias com venda de afiliado da TikTok, por loja. "n" conta pedidos (um pedido com vários produtos conta uma vez).
export type PendenteCriador = { loja: string; dia: string; n: number };
type LinhaAfiliado = { mp?: string; contaId: string; pedido: string; afiliado: number; origem: string; criador: string; data: string };

function diasDe(linhas: LinhaAfiliado[], serve: (l: LinhaAfiliado, c: CriadorVenda | null) => boolean): PendenteCriador[] {
  const m = new Map<string, { loja: string; dia: string; pedidos: Set<string> }>();
  for (const l of linhas) {
    if ((l.mp && l.mp !== "tiktok_shop") || !l.contaId || l.origem === "amostra") continue;
    if (!serve(l, lerCriador(l.criador))) continue;
    const dia = diaBrasilia(l.data);
    if (!dia) continue;
    const k = `${l.contaId}|${dia}`;
    const e = m.get(k) ?? { loja: l.contaId, dia, pedidos: new Set<string>() };
    e.pedidos.add(l.pedido);
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ loja: e.loja, dia: e.dia, n: e.pedidos.size })).sort((a, b) => b.dia.localeCompare(a.dia));
}

const ehVendaAfiliado = (l: LinhaAfiliado, c: CriadorVenda | null) => !!c || l.afiliado > 0 || l.origem === "afiliado";

// Vendas de afiliado da TikTok ainda sem @ (ou só com @ provável), agrupadas por loja e dia: é o que a tela manda identificar.
export function pendentesDeCriador(linhas: LinhaAfiliado[]): PendenteCriador[] {
  return diasDe(linhas, (l, c) => !(c && !c.provavel) && ehVendaAfiliado(l, c)); // quem já tem @ certo não entra
}

// Todos os dias com venda de afiliado, inclusive os já identificados: é o que o "Refazer todos" confere de novo.
export function diasDeAfiliado(linhas: LinhaAfiliado[]): PendenteCriador[] {
  return diasDe(linhas, ehVendaAfiliado);
}
