// Regras comuns do painel de ADS do Mercado Livre e da Shopee: números, soma por dia e intervalos.
// Sem nada de servidor: a tela e a API usam o mesmo código.
import { diaNoFuso, intervaloAds, numero, somarDias, type PeriodoId } from "@/lib/ads-tiktok";

export type CanalAds = "ml" | "shopee";

// Um dia (ou uma soma de dias). Número null = o marketplace não informou (a tela escreve "—").
export type MetricasAds = { gasto: number; impressoes: number | null; cliques: number | null; pedidos: number | null; receita: number | null };
export type DiaAds = MetricasAds & { data: string }; // data AAAA-MM-DD
export type CampanhaCanal = { id: string; nome: string; status: string; orcamento: number | null; metricas: MetricasAds };
export type ResumoCanal = {
  canal: CanalAds;
  conta: { id: string; nome: string; moeda: string; saldo: number | null };
  hoje: string;
  periodo: { id: PeriodoId; de: string; ate: string };
  mesDe: string;
  dia: MetricasAds | null; // gasto de hoje
  mes: MetricasAds | null; // mês corrente até hoje
  periodoTotais: MetricasAds | null;
  diario: DiaAds[]; // janela lida (até 31 dias)
  campanhas: CampanhaCanal[];
  // Composição do gasto quando ele vem de mais de uma fonte (Shopee: anúncios CPC + GMV Max). Valor null = não lido.
  partes?: ParteGasto[];
  avisos: string[];
  tecnico: string[]; // uma linha por chamada feita ao marketplace (para "Copiar relatório")
  geradoEm: string;
};
export type ParteGasto = { nome: string; dia: number | null; mes: number | null; periodo: number | null };

// Divide [de, ate] em blocos de no máximo `max` dias, sempre com o início ANTES do fim (a Shopee recusa início igual
// ao fim e mais de 1 mês por chamada). Um bloco de um dia só começa na véspera; o dia repetido sai na junção.
export function blocosDatas(de: string, ate: string, max = 30): { de: string; ate: string }[] {
  const out: { de: string; ate: string }[] = [];
  let ini = de;
  while (ini <= ate) {
    let fim = somarDias(ini, max - 1);
    if (fim > ate) fim = ate;
    const inicio = fim === ini ? somarDias(fim, -1) : ini;
    out.push({ de: inicio, ate: fim });
    ini = somarDias(fim, 1);
  }
  return out;
}

// Junta dias vindos de blocos que se sobrepõem: um registro por data.
export function unirDias(listas: DiaAds[][]): DiaAds[] {
  const mapa = new Map<string, DiaAds>();
  for (const l of listas) for (const d of l) mapa.set(d.data, d);
  return Array.from(mapa.values()).sort((a, b) => (a.data < b.data ? -1 : 1));
}

export const vazio = (): MetricasAds => ({ gasto: 0, impressoes: null, cliques: null, pedidos: null, receita: null });

const somaNula = (a: number | null, b: number | null): number | null => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

export function somarMetricas(lista: MetricasAds[]): MetricasAds {
  return lista.reduce<MetricasAds>(
    (t, m) => ({
      gasto: t.gasto + (Number.isFinite(m.gasto) ? m.gasto : 0),
      impressoes: somaNula(t.impressoes, m.impressoes),
      cliques: somaNula(t.cliques, m.cliques),
      pedidos: somaNula(t.pedidos, m.pedidos),
      receita: somaNula(t.receita, m.receita),
    }),
    vazio()
  );
}

// Soma os dias que caem dentro de [de, ate] (inclusive). Dia sem registro conta zero.
export function somarIntervalo(dias: DiaAds[], de: string, ate: string): MetricasAds {
  return somarMetricas(dias.filter((d) => d.data >= de && d.data <= ate));
}

// Junta registros de várias campanhas no mesmo dia.
export function agruparPorDia(linhas: DiaAds[]): DiaAds[] {
  const mapa = new Map<string, DiaAds[]>();
  for (const l of linhas) mapa.set(l.data, [...(mapa.get(l.data) ?? []), l]);
  return Array.from(mapa.entries())
    .map(([data, ls]) => ({ data, ...somarMetricas(ls) }))
    .sort((a, b) => (a.data < b.data ? -1 : 1));
}

const div = (a: number | null, b: number | null): number | null => (a == null || b == null || b === 0 ? null : a / b);
export const ctr = (m: MetricasAds) => (div(m.cliques, m.impressoes) == null ? null : (m.cliques as number) / (m.impressoes as number) * 100);
export const cpc = (m: MetricasAds) => div(m.gasto, m.cliques);
export const roas = (m: MetricasAds) => div(m.receita, m.gasto);
export const acos = (m: MetricasAds) => (div(m.gasto, m.receita) == null ? null : (m.gasto / (m.receita as number)) * 100);
export const custoPorPedido = (m: MetricasAds) => div(m.gasto, m.pedidos);

export const pctTxt = (v: number | null): string => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

// Janela de leitura: cobre o mês até hoje e o período escolhido (no máximo 31 dias para trás).
export function janelaLeitura(hoje: string, periodo: PeriodoId): { de: string; ate: string; periodo: { de: string; ate: string }; mesDe: string } {
  const p = intervaloAds(periodo, hoje);
  const mesDe = `${hoje.slice(0, 8)}01`;
  const de = [mesDe, p.de, somarDias(hoje, -29)].reduce((a, b) => (a < b ? a : b));
  return { de, ate: hoje, periodo: p, mesDe };
}

export const hojeBrasilia = () => diaNoFuso("America/Sao_Paulo");
export { numero };

// "15-12-2026" (Shopee) -> "2026-12-15"
export function dataShopeeParaIso(d: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : d.trim().slice(0, 10);
}
// "2026-12-15" -> "15-12-2026"
export function isoParaDataShopee(d: string): string {
  return d.split("-").reverse().join("-");
}
