// Criador (@) de uma venda de afiliado, como fica guardado em sales.affiliate_handle (texto):
//   "=@fulano"             CONFIRMADO: veio da própria TikTok (lista oficial de afiliados ou arquivo "Pedidos de afiliados" do Seller Center).
//                          O cruzamento automático nunca troca nem apaga um @ confirmado.
//   "@fulano"              identificado com certeza pelo cruzamento dos relatórios
//   "~@fulano"             provável (um só candidato)
//   "~@fulano|@outro"      provável: candidatos, o mais provável primeiro
// Sem nova coluna no banco: quem lê usa lerCriador(); quem grava usa textoCriador().

export type CriadorVenda = { principal: string; provavel: boolean; confirmado: boolean; candidatos: string[] };

const limpa = (h: string) => h.trim().replace(/^[~=@\s]+/, "");

export function lerCriador(bruto: unknown): CriadorVenda | null {
  const t = String(bruto ?? "").trim();
  if (!t) return null;
  const provavel = t.startsWith("~");
  const confirmado = t.startsWith("=");
  const candidatos = t
    .replace(/^[~=]/, "")
    .split("|")
    .map(limpa)
    .filter(Boolean);
  return candidatos.length ? { principal: candidatos[0], provavel, confirmado: confirmado && !provavel, candidatos } : null;
}

// confirmado = o @ veio da TikTok (não de um cruzamento); só vale com um único criador
export function textoCriador(handles: string[], certo: boolean, confirmado = false): string {
  const lista = Array.from(new Set(handles.map(limpa).filter(Boolean)))
    .slice(0, 6)
    .map((h) => `@${h}`);
  if (!lista.length) return "";
  if (certo && lista.length === 1) return confirmado ? `=${lista[0]}` : lista[0];
  return `~${lista.join("|")}`;
}

// O @ gravado veio da TikTok (lista oficial ou arquivo do Seller Center)? Esse não se mexe.
export const criadorConfirmado = (bruto: unknown): boolean => !!lerCriador(bruto)?.confirmado;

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
  criador: string; // texto curto: "@fulano", "provável @a +1", "aguardando" ou "sem @" ("" quando não vale mostrar)
  criadorTipo: "certo" | "provavel" | "aguardando" | "sem" | "";
  criadorCompleto: string; // "@fulano", "provável @a ou @b", "aguardando (identifica de manhã)" ou "não identificado"
  dica: string; // explicação curta para a dica ao tocar na etiqueta ("" quando não há o que explicar)
};

type VendaAfiliado = { mp?: string; origem: string; afiliado: number; criador: string; data?: string };

// A TikTok não manda o criador dentro do pedido. O app descobre cruzando os pedidos do dia com os relatórios de vídeos e LIVEs da loja, e a
// TikTok só fecha esses relatórios no dia seguinte. O robô da madrugada (~5h50, ver /api/cron/tiktok-criadores) olha 1, 2 e 3 dias atrás, uma
// vez por madrugada, e nunca o dia de hoje. Então:
//  - "aguardando": pedido de hoje, ou de ontem antes das 6h (o robô ainda não passou nele)
//  - "sem @ por enquanto": já passou pelo robô, os números não fecharam, mas ele ainda tenta de novo (até 3 dias depois da venda)
//  - "sem @": passou do prazo do robô; só o botão "Reprocessar todos sem @" tenta de novo
export const HORA_DO_ROBO_DOS_CRIADORES = 6; // hora de Brasília a partir da qual o robô da madrugada já rodou

const horaBrasilia = (agora: number) => new Date(agora - 3 * 3600_000).getUTCHours();

// Há quantos dias (no calendário de Brasília) foi a venda: 0 = hoje. null quando a data não vale.
function idadeEmDias(data: string | undefined, agora: number): number | null {
  const dia = data ? diaBrasilia(data) : "";
  if (!dia) return null;
  const hoje = diaBrasilia(new Date(agora).toISOString());
  return Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86_400_000);
}

export function aguardandoRelatorio(data: string | undefined, agora: number = Date.now()): boolean {
  const d = idadeEmDias(data, agora);
  return d !== null && (d <= 0 || (d === 1 && horaBrasilia(agora) < HORA_DO_ROBO_DOS_CRIADORES));
}

// O robô ainda vai tentar este pedido (de novo)? Hoje de manhã ele ainda alcança quem tem até 3 dias; depois das 6h só quem tem até 2.
export function roboAindaTenta(data: string | undefined, agora: number = Date.now()): boolean {
  const d = idadeEmDias(data, agora);
  return d !== null && (d <= 2 || (d === 3 && horaBrasilia(agora) < HORA_DO_ROBO_DOS_CRIADORES));
}

const DICA_CERTO = "Criador identificado.";
const DICA_CONFIRMADO = "Criador confirmado pela própria TikTok (lista oficial ou arquivo do Seller Center).";
const DICA_PROVAVEL = "Provável: mais de um criador vendeu nesse dia e a TikTok não diz qual fechou este pedido. Para o @ exato, importe o arquivo de pedidos de afiliados do Seller Center (painel acima da lista).";
const DICA_AGUARDANDO = "Aguardando: a TikTok só fecha os relatórios de vídeos e LIVEs no dia seguinte. O app identifica o criador sozinho de manhã (por volta das 6h).";
const DICA_SEM_RECENTE = "Sem @ por enquanto: os números da TikTok ainda não fecham com certeza e o app não chuta. Ele tenta de novo sozinho de manhã, até 3 dias depois da venda. Para tentar agora, use “Reprocessar todos sem @” no painel acima da lista; para o @ exato, importe o arquivo do Seller Center.";
const DICA_SEM = "Sem @: a TikTok não manda o criador no pedido e os relatórios não fecharam com certeza, então o app não chuta (e já passou do prazo da tentativa automática). Use “Reprocessar todos sem @” no painel acima da lista, ou importe o arquivo de pedidos de afiliados do Seller Center para o @ exato.";

// O que a lista de pedidos mostra de uma venda: de onde veio (LIVE, vídeo, vitrine ou só "Afiliado", quando a TikTok não diz) e quem é o
// criador. Venda da TikTok com comissão de afiliado e nenhum @ gravado aparece como "aguardando" (o robô da madrugada ainda não passou nela)
// ou "sem @" (os relatórios não fecharam), para ninguém achar que o dado sumiu.
export function situacaoAfiliado(v: VendaAfiliado, agora: number = Date.now()): SituacaoAfiliado {
  const c = lerCriador(v.criador);
  const amostra = v.origem === "amostra";
  const comAfiliado = v.afiliado > 0 || !!c || v.origem === "live" || v.origem === "video" || v.origem === "vitrine" || v.origem === "afiliado";
  const tom = ORIGENS_VENDA[v.origem] ? v.origem : v.origem ? "outro" : comAfiliado ? "afiliado" : "";
  const origem = tom === "outro" ? v.origem : tom ? ORIGENS_VENDA[tom] : "";
  if (c) {
    const mais = c.candidatos.length > 1 ? ` +${c.candidatos.length - 1}` : "";
    return c.provavel
      ? { tom, origem, criador: `provável @${c.principal}${mais}`, criadorTipo: "provavel", criadorCompleto: rotuloCriador(v.criador), dica: DICA_PROVAVEL }
      : { tom, origem, criador: `@${c.principal}`, criadorTipo: "certo", criadorCompleto: `@${c.principal}`, dica: c.confirmado ? DICA_CONFIRMADO : DICA_CERTO };
  }
  const semArroba = v.mp === "tiktok_shop" && comAfiliado && !amostra && v.origem !== "anuncio";
  if (!semArroba) return { tom, origem, criador: "", criadorTipo: "", criadorCompleto: "", dica: "" };
  if (aguardandoRelatorio(v.data, agora)) {
    return { tom, origem, criador: "aguardando", criadorTipo: "aguardando", criadorCompleto: "aguardando (identifica de manhã)", dica: DICA_AGUARDANDO };
  }
  return { tom, origem, criador: "sem @", criadorTipo: "sem", criadorCompleto: "não identificado", dica: roboAindaTenta(v.data, agora) ? DICA_SEM_RECENTE : DICA_SEM };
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
