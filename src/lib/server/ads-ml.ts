// ADS do Mercado Livre (Product Ads). Só leitura.
// Chamadas (página "Product Ads – leitura" do Mercado Livre e integrações que usam a API em produção, dez/2026):
//   GET /advertising/advertisers?product_id=PADS                                       [Api-Version: 1]
//       -> anunciante (advertiser_id, site_id). 404 "No permissions found for user_id" = o vendedor não ativou o Product Ads.
//   GET /advertising/{SITE}/advertisers/{ID}/product_ads/campaigns/search               [api-version: 2]
//       ?date_from&date_to&metrics=...&metrics_summary=true  -> campanhas com os números do período e o resumo
//       ?date_from&date_to&metrics=...&aggregation_type=DAILY -> números por dia
//   Se esse endereço não existir (404), tenta o mesmo com o prefixo /marketplace.
// Os endereços antigos (/advertising/advertisers/{ID}/product_ads/campaigns e /advertising/product_ads/campaigns/{ID})
// foram desligados pelo Mercado Livre (404 "No static resource"). Métricas: até 90 dias para trás.
// 401/403 = a autorização não inclui a permissão de Publicidade (o app precisa dela no DevCenter e a conta reconecta).
import { ML_API, getAccessToken, getConnection } from "@/lib/server/ml";
import { agruparPorDia, janelaLeitura, numero, somarIntervalo, somarMetricas, type CampanhaCanal, type DiaAds, type MetricasAds, type ResumoCanal } from "@/lib/ads-canal";
import { diaNoFuso, texto, type PeriodoId } from "@/lib/ads-tiktok";
import type { SondaAds } from "@/lib/ads-conexoes";

// Métricas usadas por integrações em produção. Se o Mercado Livre recusar a lista (400), tenta só as essenciais.
const METRICAS = "clicks,prints,cost,roas,acos,direct_amount,indirect_amount,total_amount,direct_items_quantity,indirect_items_quantity,direct_units_quantity,indirect_units_quantity";
const METRICAS_MIN = "clicks,prints,cost,total_amount";
const POR_PAGINA = 50;
const MAX_PAGINAS = 6; // até 300 campanhas (ou linhas por dia) por leitura

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

class ErroMlAds extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

type Diario = { linhas: string[]; acesso: boolean };

async function chamarAds<T>(token: string, caminho: string, versao: "1" | "2"): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${ML_API}${caminho}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Api-Version": versao },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ErroMlAds("O Mercado Livre não respondeu em 15 s", 0);
  }
  if (r.status === 204) return {} as T; // sem conteúdo (ex.: anunciante migrado)
  const j = (await r.json().catch(() => ({}))) as Obj;
  if (!r.ok) throw new ErroMlAds(`${texto(j.message) || texto(j.error) || `HTTP ${r.status}`} [${r.status}]`, r.status);
  return j as T;
}

const msgDe = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 300);
const statusDe = (e: unknown) => (e instanceof ErroMlAds ? e.status : 0);

function lerMetricas(m: Obj): MetricasAds {
  const somaN = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
  const receita = numero(m.total_amount) ?? somaN(numero(m.direct_amount), numero(m.indirect_amount));
  const pedidos =
    somaN(numero(m.direct_items_quantity), numero(m.indirect_items_quantity)) ??
    somaN(numero(m.direct_units_quantity), numero(m.indirect_units_quantity)) ??
    numero(m.units_quantity);
  return { gasto: numero(m.cost) ?? 0, impressoes: numero(m.prints), cliques: numero(m.clicks), pedidos, receita };
}

// Acha, na resposta, os registros com "date". Cada registro traz os números dentro de "metrics" ou soltos.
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

function lerCampanha(x: Obj): CampanhaCanal | null {
  const id = texto(x.id) || texto(x.campaign_id);
  if (!id) return null;
  return { id, nome: texto(x.name) || `Campanha ${id}`, status: texto(x.status), orcamento: numero(x.budget), metricas: lerMetricas(ehObj(x.metrics) ? x.metrics : {}) };
}

// ---------- anunciante ----------

type Anunciante = { estado: "ok"; advId: string; site: string; nome: string } | { estado: "sem_ads" } | { estado: "sem_permissao" } | { estado: "erro" };

async function anunciante(d: Diario, token: string): Promise<Anunciante> {
  const rota = "GET /advertising/advertisers?product_id=PADS";
  try {
    const v = await chamarAds<{ advertisers?: unknown }>(token, "/advertising/advertisers?product_id=PADS", "1");
    const lista = (Array.isArray(v.advertisers) ? v.advertisers : []).filter(ehObj);
    d.linhas.push(`OK   ${rota} · ${lista.length} anunciante(s)`);
    const a = lista.find((x) => texto(x.site_id) === "MLB") ?? lista[0];
    if (!a || !texto(a.advertiser_id)) return { estado: "sem_ads" };
    d.linhas.push(`     anunciante ${texto(a.advertiser_id)} · site ${texto(a.site_id) || "MLB"}`);
    return { estado: "ok", advId: texto(a.advertiser_id), site: texto(a.site_id) || "MLB", nome: texto(a.advertiser_name) || texto(a.account_name) };
  } catch (e) {
    const st = statusDe(e);
    d.linhas.push(`FALHOU ${rota} · ${msgDe(e)}`);
    if (st === 404) return { estado: "sem_ads" };
    if (st === 401 || st === 403) {
      d.acesso = true;
      return { estado: "sem_permissao" };
    }
    return { estado: "erro" };
  }
}

// ---------- busca de campanhas (com métricas) ----------

// Prefixo do endereço que respondeu por último (vale enquanto a instância do servidor viver).
let prefixoQueFunciona: "" | "/marketplace" = "";

async function buscar(d: Diario, token: string, site: string, adv: string, query: string, rotulo: string): Promise<{ v?: Obj; status?: number }> {
  const prefixos: ("" | "/marketplace")[] = prefixoQueFunciona === "" ? ["", "/marketplace"] : ["/marketplace", ""];
  let ultimo = 0;
  for (const p of prefixos) {
    const caminho = `${p}/advertising/${site}/advertisers/${adv}/product_ads/campaigns/search`;
    try {
      const v = await chamarAds<Obj>(token, `${caminho}?${query}`, "2");
      prefixoQueFunciona = p;
      const n = Array.isArray(v.results) ? v.results.length : 0;
      d.linhas.push(`OK   GET ${caminho} [${rotulo}] · ${n} registro(s)${ehObj(v.metrics_summary) ? " + resumo" : ""}`);
      return { v };
    } catch (e) {
      ultimo = statusDe(e);
      d.linhas.push(`FALHOU GET ${caminho} [${rotulo}] · ${msgDe(e)}`);
      if (ultimo === 401 || ultimo === 403) {
        d.acesso = true;
        return { status: ultimo }; // o outro endereço daria a mesma recusa
      }
      if (ultimo !== 404 && ultimo !== 405) return { status: ultimo }; // erro de parâmetro ou do servidor: trocar o endereço não resolve
    }
  }
  return { status: ultimo };
}

type Paginas = { results: Obj[]; resumo: Obj | null; incompleto: boolean };

// Lê todas as páginas (até MAX_PAGINAS). Se o Mercado Livre recusar a lista de métricas, tenta a lista essencial.
async function paginas(d: Diario, token: string, site: string, adv: string, de: string, ate: string, extra: string, rotulo: string): Promise<Paginas | undefined> {
  for (const metricas of [METRICAS, METRICAS_MIN]) {
    const out: Paginas = { results: [], resumo: null, incompleto: false };
    let recusouMetricas = false;
    for (let pg = 0; pg < MAX_PAGINAS; pg++) {
      const q = `limit=${POR_PAGINA}&offset=${pg * POR_PAGINA}&date_from=${de}&date_to=${ate}&metrics=${metricas}${extra}`;
      const r = await buscar(d, token, site, adv, q, `${rotulo}${pg ? ` pág. ${pg + 1}` : ""}${metricas === METRICAS_MIN ? " métricas essenciais" : ""}`);
      if (!r.v) {
        if (pg === 0 && r.status === 400 && metricas === METRICAS) recusouMetricas = true;
        else if (pg > 0) out.incompleto = true;
        if (pg === 0 && !recusouMetricas) return undefined;
        break;
      }
      const lista = (Array.isArray(r.v.results) ? r.v.results : []).filter(ehObj);
      out.results.push(...lista);
      if (ehObj(r.v.metrics_summary)) out.resumo = r.v.metrics_summary;
      const total = numero(ehObj(r.v.paging) ? r.v.paging.total : null);
      if (lista.length < POR_PAGINA || (total != null && (pg + 1) * POR_PAGINA >= total)) break;
      if (pg === MAX_PAGINAS - 1) out.incompleto = true;
    }
    if (!recusouMetricas) return out;
  }
  return undefined;
}

// Totais de um intervalo: o resumo do Mercado Livre ou, sem ele, a soma das campanhas.
async function totaisDoIntervalo(d: Diario, token: string, site: string, adv: string, de: string, ate: string, rotulo: string): Promise<MetricasAds | null> {
  const r = await paginas(d, token, site, adv, de, ate, "&metrics_summary=true", rotulo);
  if (!r) return null;
  return r.resumo ? lerMetricas(r.resumo) : somarMetricas(r.results.map((x) => lerMetricas(ehObj(x.metrics) ? x.metrics : {})));
}

// ---------- resumo da tela ----------

export async function resumoMl(storeId: string, mlUserId: string | null, periodo: PeriodoId, hoje: string): Promise<ResumoCanal> {
  const conn = await getConnection(storeId, mlUserId);
  if (!conn) throw new Error("Essa conta do Mercado Livre não está conectada.");
  const token = await getAccessToken(storeId, conn.ml_user_id);
  if (!token) throw new Error("Não consegui renovar o acesso ao Mercado Livre. Reconecte a conta em Integrações.");
  const d: Diario = { linhas: [], acesso: false };
  const avisos: string[] = [];
  const j = janelaLeitura(hoje, periodo);

  const base: ResumoCanal = {
    canal: "ml",
    conta: { id: conn.ml_user_id, nome: conn.nickname || conn.ml_user_id, moeda: "BRL", saldo: null },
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

  // 1) Anunciante
  const an = await anunciante(d, token);
  if (an.estado === "sem_ads") {
    avisos.push("Esta conta ainda não usa o Product Ads. Ative a Publicidade no Mercado Livre (exige reputação amarela ou melhor, 15 dias de cadastro e vendas mínimas).");
    return base;
  }
  if (an.estado === "sem_permissao") {
    avisos.push("O Mercado Livre não liberou a leitura dos anúncios desta conta. Reconecte a conta em Integrações para autorizar de novo.");
    return base;
  }
  if (an.estado === "erro") {
    avisos.push("Não consegui consultar o Product Ads agora. Tente de novo; se continuar, copie o relatório técnico.");
    return base;
  }
  if (an.nome) base.conta.nome = an.nome;

  // 2) Campanhas com os números do período (e o resumo) e 3) números por dia, ao mesmo tempo
  const [per, porDia] = await Promise.all([
    paginas(d, token, an.site, an.advId, j.periodo.de, j.periodo.ate, "&metrics_summary=true", "período"),
    paginas(d, token, an.site, an.advId, j.de, j.ate, "&aggregation_type=DAILY", "por dia"),
  ]);

  const campanhas = (per?.results ?? []).map(lerCampanha).filter((c): c is CampanhaCanal => !!c);
  const diario = porDia ? agruparPorDia(diasDaResposta(porDia.results)) : [];
  base.campanhas = campanhas;
  base.diario = diario;

  if (per) base.periodoTotais = per.resumo ? lerMetricas(per.resumo) : somarMetricas(campanhas.map((c) => c.metricas));

  if (porDia && (diario.length || !porDia.results.length)) {
    base.dia = somarIntervalo(diario, hoje, hoje);
    base.mes = somarIntervalo(diario, j.mesDe, hoje);
    if (!base.periodoTotais) base.periodoTotais = somarIntervalo(diario, j.periodo.de, j.periodo.ate);
  } else {
    // Sem a lista por dia: pede o total de hoje e o do mês direto
    if (porDia) d.linhas.push("     a resposta por dia veio sem datas: usei os totais de hoje e do mês");
    const [th, tm] = await Promise.all([
      totaisDoIntervalo(d, token, an.site, an.advId, hoje, hoje, "hoje"),
      j.mesDe === hoje ? Promise.resolve(null) : totaisDoIntervalo(d, token, an.site, an.advId, j.mesDe, hoje, "mês"),
    ]);
    base.dia = th;
    base.mes = j.mesDe === hoje ? th : tm;
    if (base.dia || base.mes) avisos.push("O Mercado Livre não devolveu o gasto dia a dia; os totais de hoje e do mês estão certos, mas o gráfico por dia ficou vazio.");
  }

  if (!per && !porDia) {
    avisos.push(
      d.acesso
        ? "O Mercado Livre não liberou a leitura dos números dos anúncios. Reconecte a conta em Integrações para autorizar de novo."
        : "Não consegui ler os números do Product Ads agora. Tente de novo; se continuar, copie o relatório técnico."
    );
  } else if (per && !campanhas.length) {
    avisos.push("Nenhuma campanha de Product Ads com movimento no período.");
  }
  if (per?.incompleto || porDia?.incompleto) avisos.push("A conta tem muitas campanhas: parte delas ficou fora desta leitura e os totais podem estar menores.");
  return base;
}

// ---------- teste de conexão (tela de conexões) ----------

export async function sondarMl(storeId: string, mlUserId: string): Promise<SondaAds> {
  const tecnico: string[] = [];
  let token: string | null = null;
  try {
    token = await getAccessToken(storeId, mlUserId);
  } catch (e) {
    tecnico.push(`FALHOU renovar o acesso · ${msgDe(e)}`);
  }
  if (!token) return { estado: "reconectar", tecnico: tecnico.length ? tecnico : ["Sem acesso válido ao Mercado Livre"] };
  const d: Diario = { linhas: tecnico, acesso: false };
  const an = await anunciante(d, token);
  if (an.estado !== "ok") return { estado: an.estado, tecnico };
  const hoje = diaNoFuso("America/Sao_Paulo");
  const r = await buscar(d, token, an.site, an.advId, `limit=1&offset=0&date_from=${hoje}&date_to=${hoje}&metrics=cost`, "teste");
  if (r.v) return { estado: "ok", tecnico, info: `anunciante ${an.advId}` };
  if (r.status === 401 || r.status === 403) return { estado: "sem_permissao", tecnico };
  return { estado: "erro", tecnico };
}
