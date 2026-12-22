// ADS do Mercado Livre (Product Ads). Só leitura.
// Chamadas (documentação do Mercado Livre, Product Ads):
//   GET /advertising/advertisers?product_id=PADS                          -> anunciante (advertiser_id, site_id)   [Api-Version: 1]
//   GET /marketplace/advertising/{SITE}/advertisers/{ID}/product_ads/campaigns  -> lista de campanhas                 [api-version: 2]
//   GET /marketplace/advertising/{SITE}/product_ads/campaigns/{CAMPANHA}?date_from&date_to&metrics=...&aggregation_type=DAILY
//                                                                          -> números por dia de cada campanha        [api-version: 2]
// Se o endereço novo falhar, tenta o antigo (/advertising/...), que ainda aparece em parte da documentação.
// O Mercado Livre não tem endpoint de saldo: o painel mostra o orçamento de cada campanha.
import { ML_API, getAccessToken, getConnection } from "@/lib/server/ml";
import { agruparPorDia, janelaLeitura, numero, somarIntervalo, somarMetricas, type CampanhaCanal, type DiaAds, type MetricasAds, type ResumoCanal } from "@/lib/ads-canal";
import { texto, type PeriodoId } from "@/lib/ads-tiktok";

const METRICAS = "clicks,prints,cost,cpc,acos,ctr,cvr,roas,units_quantity,direct_amount,indirect_amount,total_amount";
const SIMULTANEAS = 4;
const MAX_CAMPANHAS = 40;

type Diario = { linhas: string[]; acesso: boolean };

async function chamarAds<T>(token: string, caminho: string, versao: "1" | "2"): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${ML_API}${caminho}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Api-Version": versao },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("O Mercado Livre não respondeu em 15 s");
  }
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`${texto(j.message) || `HTTP ${r.status}`} [${r.status}]`);
  return j as T;
}

// Tenta cada caminho em ordem e registra o resultado de cada tentativa.
async function tentarCaminhos<T>(d: Diario, token: string, versao: "1" | "2", caminhos: string[], resumo: (v: T) => string): Promise<T | undefined> {
  for (const c of caminhos) {
    try {
      const v = await chamarAds<T>(token, c, versao);
      d.linhas.push(`OK   GET ${c.split("?")[0]} · ${resumo(v)}`);
      return v;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/\[(401|403)\]/.test(msg)) d.acesso = true;
      d.linhas.push(`FALHOU GET ${c.split("?")[0]} · ${msg}`);
    }
  }
  return undefined;
}

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

function lerMetricas(m: Obj): MetricasAds {
  const direto = numero(m.direct_amount);
  const indireto = numero(m.indirect_amount);
  const receita = numero(m.total_amount) ?? (direto == null && indireto == null ? null : (direto ?? 0) + (indireto ?? 0));
  const un = numero(m.units_quantity);
  const unSoma = numero(m.direct_units_quantity) == null && numero(m.indirect_units_quantity) == null ? null : (numero(m.direct_units_quantity) ?? 0) + (numero(m.indirect_units_quantity) ?? 0);
  return { gasto: numero(m.cost) ?? 0, impressoes: numero(m.prints), cliques: numero(m.clicks), pedidos: un ?? unSoma, receita };
}

// Acha, na resposta, a lista de registros com "date". Cada registro traz os números dentro de "metrics" ou soltos.
export function diasDaResposta(j: unknown): DiaAds[] {
  const out: DiaAds[] = [];
  const visitar = (v: unknown, prof: number) => {
    if (prof > 4) return;
    if (Array.isArray(v)) {
      const comData = v.filter((x) => ehObj(x) && typeof x.date === "string");
      if (comData.length) {
        for (const x of comData as Obj[]) out.push({ data: String(x.date).slice(0, 10), ...lerMetricas(ehObj(x.metrics) ? x.metrics : x) });
        return;
      }
      v.forEach((x) => visitar(x, prof + 1));
    } else if (ehObj(v)) {
      Object.keys(v).forEach((k) => visitar(v[k], prof + 1));
    }
  };
  visitar(j, 0);
  return out;
}

function lerCampanha(x: Obj): { id: string; nome: string; status: string; orcamento: number | null } | null {
  const id = texto(x.id) || texto(x.campaign_id);
  if (!id) return null;
  return { id, nome: texto(x.name) || `Campanha ${id}`, status: texto(x.status), orcamento: numero(x.budget) };
}

async function emLotes<T, R>(itens: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < itens.length; i += n) out.push(...(await Promise.all(itens.slice(i, i + n).map(f))));
  return out;
}

export async function resumoMl(storeId: string, mlUserId: string | null, periodo: PeriodoId, hoje: string): Promise<ResumoCanal> {
  const conn = await getConnection(storeId, mlUserId);
  if (!conn) throw new Error("Essa conta do Mercado Livre não está conectada.");
  const token = await getAccessToken(storeId, conn.ml_user_id);
  if (!token) throw new Error("Não consegui renovar o acesso ao Mercado Livre. Reconecte a conta em Integrações.");
  const d: Diario = { linhas: [], acesso: false };
  const avisos: string[] = [];
  const j = janelaLeitura(hoje, periodo);

  // 1) Anunciante
  const anun = await tentarCaminhos<{ advertisers?: Obj[] }>(d, token, "1", [`/advertising/advertisers?product_id=PADS&user_id=${encodeURIComponent(conn.ml_user_id)}`, "/advertising/advertisers?product_id=PADS"], (v) => `${v.advertisers?.length ?? 0} anunciante(s)`);
  const lista = anun?.advertisers ?? [];
  const a = lista.find((x) => texto(x.site_id) === "MLB") ?? lista[0];
  const advId = a ? texto(a.advertiser_id) : "";
  const site = a ? texto(a.site_id) || "MLB" : "MLB";
  const nome = (a && (texto(a.advertiser_name) || texto(a.account_name))) || conn.nickname || conn.ml_user_id;

  const base: ResumoCanal = {
    canal: "ml",
    conta: { id: conn.ml_user_id, nome, moeda: "BRL", saldo: null },
    hoje,
    periodo: { id: periodo, ...j.periodo },
    mesDe: j.mesDe,
    dia: null,
    mes: null,
    periodoTotais: null,
    diario: [],
    campanhas: [],
    avisos,
    tecnico: d.linhas,
    geradoEm: new Date().toISOString(),
  };

  if (!advId) {
    avisos.push(
      d.acesso
        ? "O Mercado Livre recusou o acesso ao Product Ads. Reconecte a conta em Integrações e confira se o app tem a permissão de publicidade."
        : "Não encontrei anunciante de Product Ads nesta conta. Ative em Mercado Livre > Anúncios > Publicidade (exige reputação amarela ou melhor)."
    );
    return base;
  }
  d.linhas.unshift(`Anunciante ${advId} · site ${site}`);

  // 2) Campanhas
  const lc = await tentarCaminhos<Obj>(
    d,
    token,
    "2",
    [`/marketplace/advertising/${site}/advertisers/${advId}/product_ads/campaigns?limit=50&offset=0`, `/advertising/advertisers/${advId}/product_ads/campaigns?limit=50&offset=0`],
    (v) => `${Array.isArray(v.results) ? v.results.length : 0} campanha(s)`
  );
  const campanhasLidas = ((Array.isArray(lc?.results) ? (lc?.results as Obj[]) : []).map(lerCampanha).filter(Boolean) as NonNullable<ReturnType<typeof lerCampanha>>[]).slice(0, MAX_CAMPANHAS);
  if (!lc) avisos.push("Não consegui ler a lista de campanhas. Veja o relatório técnico.");
  else if (!campanhasLidas.length) avisos.push("Nenhuma campanha de Product Ads encontrada nesta conta.");

  // 3) Números por dia de cada campanha (janela de até 31 dias)
  const q = `date_from=${j.de}&date_to=${j.ate}&metrics=${METRICAS}&aggregation_type=DAILY`;
  const porCampanha = await emLotes(campanhasLidas, SIMULTANEAS, async (c) => {
    const r = await tentarCaminhos<unknown>(d, token, "2", [`/marketplace/advertising/${site}/product_ads/campaigns/${c.id}?${q}`, `/advertising/product_ads/campaigns/${c.id}?${q}`], (v) => `${diasDaResposta(v).length} dia(s)`);
    return { c, dias: r === undefined ? undefined : diasDaResposta(r), bruto: r };
  });

  const todos = porCampanha.flatMap((x) => x.dias ?? []);
  const falhas = porCampanha.filter((x) => x.dias === undefined).length;
  const semDias = porCampanha.filter((x) => x.dias && !x.dias.length).length;
  if (campanhasLidas.length && falhas === campanhasLidas.length) avisos.push("Não consegui ler os números das campanhas (gasto, cliques, vendas). Veja o relatório técnico.");
  else if (falhas) avisos.push(`Não consegui ler os números de ${falhas} campanha(s); os totais podem estar menores que o real.`);
  if (campanhasLidas.length && semDias === campanhasLidas.length - falhas && semDias > 0 && !todos.length) {
    avisos.push("O Mercado Livre respondeu, mas sem a lista por dia. Veja o relatório técnico para ajustar.");
  }

  const diario = agruparPorDia(todos);
  const lido = campanhasLidas.length > 0 && falhas < campanhasLidas.length;
  base.diario = diario;
  if (lido) {
    base.dia = somarIntervalo(diario, hoje, hoje);
    base.mes = somarIntervalo(diario, j.mesDe, hoje);
    base.periodoTotais = somarIntervalo(diario, j.periodo.de, j.periodo.ate);
  }
  base.campanhas = porCampanha.map(({ c, dias }) => ({
    id: c.id,
    nome: c.nome,
    status: c.status,
    orcamento: c.orcamento,
    metricas: somarMetricas((dias ?? []).filter((x) => x.data >= j.periodo.de && x.data <= j.periodo.ate)),
  })) as CampanhaCanal[];
  avisos.push("O Mercado Livre não informa saldo por API: o orçamento aparece em cada campanha (média diária do orçamento do mês).");
  return base;
}
