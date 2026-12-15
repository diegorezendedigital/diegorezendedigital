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

// Dia (AAAA-MM-DD) no fuso de Brasília de uma data ISO
export function diaBrasilia(iso: string): string {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t - 3 * 3600_000).toISOString().slice(0, 10) : "";
}

// Vendas de afiliado da TikTok ainda sem @ (ou só com @ provável), agrupadas por loja e dia: é o que a tela manda identificar.
// "n" conta pedidos (um pedido com vários produtos conta uma vez).
export type PendenteCriador = { loja: string; dia: string; n: number };

export function pendentesDeCriador(linhas: { mp?: string; contaId: string; pedido: string; afiliado: number; origem: string; criador: string; data: string }[]): PendenteCriador[] {
  const m = new Map<string, { loja: string; dia: string; pedidos: Set<string> }>();
  for (const l of linhas) {
    if ((l.mp && l.mp !== "tiktok_shop") || !l.contaId || l.origem === "amostra") continue;
    const c = lerCriador(l.criador);
    if (c && !c.provavel) continue; // já identificado com certeza
    if (!c && !(l.afiliado > 0 || l.origem === "afiliado")) continue; // não é venda de afiliado
    const dia = diaBrasilia(l.data);
    if (!dia) continue;
    const k = `${l.contaId}|${dia}`;
    const e = m.get(k) ?? { loja: l.contaId, dia, pedidos: new Set<string>() };
    e.pedidos.add(l.pedido);
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ loja: e.loja, dia: e.dia, n: e.pedidos.size })).sort((a, b) => b.dia.localeCompare(a.dia));
}
