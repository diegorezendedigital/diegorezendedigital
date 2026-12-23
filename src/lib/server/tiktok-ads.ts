import { supabaseAdmin } from "@/lib/server/supabase-admin";
import {
  diaNoFuso,
  intervaloAds,
  juntarCampanhas,
  lerItemLista,
  lerLinhaRelatorio,
  numero,
  saldoDaResposta,
  somarCampanhas,
  texto,
  type ItemLista,
  type LinhaRelatorio,
  type NumerosCampanha,
  type PeriodoId,
  type ResumoAds,
} from "@/lib/ads-tiktok";

// ADS da TikTok (GMV Max) pela API de Marketing da TikTok for Business (v1.3). Não é a mesma API da TikTok Shop:
// tem app, autorização e token próprios (TIKTOK_ADS_APP_ID / TIKTOK_ADS_APP_SECRET). Os tokens só passam pelo servidor.
// Os nomes dos campos vêm da documentação pública; cada chamada que falha vai para o "relatório técnico" da tela
// (a resposta real da TikTok), para ajustar o que for preciso sem chutar.
const API = "https://business-api.tiktok.com/open_api/v1.3";
const PORTAL = "https://business-api.tiktok.com/portal/auth";

export function credenciaisAds(): { id: string; secret: string } | null {
  const id = process.env.TIKTOK_ADS_APP_ID?.trim();
  const secret = process.env.TIKTOK_ADS_APP_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

const siteOficial = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://www.diegorezendedigital.com.br").replace(/\/+$/, "");
// Precisa ser IGUAL ao "Advertiser redirect URL" cadastrado no app da TikTok
export const redirectAds = () => process.env.TIKTOK_ADS_REDIRECT_URI?.trim() || `${siteOficial()}/api/tiktok/ads/callback`;

export function urlAutorizacaoAds(state: string): string {
  const c = credenciaisAds();
  if (!c) throw new Error("O app de ADS da TikTok ainda não está configurado (TIKTOK_ADS_APP_ID / TIKTOK_ADS_APP_SECRET na Vercel).");
  const u = new URL(PORTAL);
  u.searchParams.set("app_id", c.id);
  u.searchParams.set("state", state);
  u.searchParams.set("redirect_uri", redirectAds());
  return u.toString();
}

export class ErroAds extends Error {
  codigo?: number | string;
  http?: number;
  constructor(mensagem: string, codigo?: number | string, http?: number) {
    super(mensagem);
    this.codigo = codigo;
    this.http = http;
  }
}

type RespostaAds<T> = { code?: number; message?: string; request_id?: string; data?: T };
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Chama a API de Marketing. Parâmetros que são lista/objeto vão como JSON na URL (jeito da TikTok).
async function chamar<T = Record<string, unknown>>(
  metodo: "GET" | "POST",
  caminho: string,
  token: string | null,
  o: { query?: Record<string, unknown>; corpo?: unknown } = {}
): Promise<T> {
  const url = new URL(`${API}${caminho}`);
  for (const [k, v] of Object.entries(o.query ?? {})) {
    if (v === undefined || v === null || v === "") continue;
    url.searchParams.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  for (let tentativa = 0; ; tentativa++) {
    const r = await fetch(url, {
      method: metodo,
      headers: { "Content-Type": "application/json", ...(token ? { "Access-Token": token } : {}) },
      body: o.corpo !== undefined ? JSON.stringify(o.corpo) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    const bruto = await r.text();
    let j: RespostaAds<T> = {};
    let json = true;
    try {
      j = bruto ? (JSON.parse(bruto) as RespostaAds<T>) : {};
    } catch {
      json = false;
    }
    // Limite de requisições da TikTok: a chamada não foi processada, espera um pouco e tenta de novo
    if ((j.code === 40100 || r.status === 429) && tentativa < 2) {
      await esperar(1500 * (tentativa + 1));
      continue;
    }
    if (!json) throw new ErroAds(`Resposta inesperada da TikTok (HTTP ${r.status})`, undefined, r.status);
    if (!r.ok || (j.code !== undefined && j.code !== 0)) throw new ErroAds(j.message || `HTTP ${r.status}`, j.code, r.status);
    return (j.data ?? {}) as T;
  }
}

// ---------- registro do que foi chamado (relatório técnico) ----------

// acesso: a TikTok recusou o acesso (permissão/token). parar: erro que tentar outra combinação não resolve (acesso recusado, sem rede, tempo esgotado).
type Diario = { linhas: string[]; acesso: boolean; parar: boolean };
const RECUSA = /access.?token|not authori[sz]ed|no permission|unauthori[sz]ed|revoked|expired|permission denied|40105|40104/i;

async function tentar<T>(d: Diario, rotulo: string, f: () => Promise<T>, resumir?: (v: T) => string): Promise<T | undefined> {
  try {
    const v = await f();
    d.linhas.push(`OK    ${rotulo}${resumir ? ` → ${resumir(v)}` : ""}`);
    return v;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const cod = e instanceof ErroAds && e.codigo != null ? `[${e.codigo}] ` : "";
    const recusado = RECUSA.test(`${cod}${msg}`);
    if (recusado) d.acesso = true;
    if (recusado || !(e instanceof ErroAds)) d.parar = true;
    d.linhas.push(`ERRO  ${rotulo} → ${cod}${msg.replace(/\s+/g, " ").slice(0, 300)}`);
    return undefined;
  }
}

// ---------- autorização ----------

type TokenAds = { access_token: string; scope?: unknown; advertiser_ids?: unknown; refresh_token?: string; expires_in?: number; refresh_expires_in?: number };

export async function trocarCodigoAds(authCode: string): Promise<TokenAds> {
  const c = credenciaisAds();
  if (!c) throw new Error("O app de ADS da TikTok ainda não está configurado.");
  const d = await chamar<TokenAds>("POST", "/oauth2/access_token/", null, { corpo: { app_id: c.id, secret: c.secret, auth_code: authCode } });
  if (!d.access_token) throw new Error("A TikTok não devolveu o acesso.");
  return d;
}

export async function anunciantesDoToken(token: string, extras: unknown = []): Promise<{ id: string; nome: string }[]> {
  const c = credenciaisAds();
  const achados = new Map<string, string>();
  if (Array.isArray(extras)) for (const x of extras) if (texto(x)) achados.set(texto(x), "");
  if (c) {
    try {
      const d = await chamar<{ list?: { advertiser_id?: unknown; advertiser_name?: unknown }[] }>("GET", "/oauth2/advertiser/get/", token, { query: { app_id: c.id, secret: c.secret } });
      for (const x of d.list ?? []) if (texto(x.advertiser_id)) achados.set(texto(x.advertiser_id), texto(x.advertiser_name));
    } catch (e) {
      if (!achados.size) throw e; // sem a lista e sem ids no token: não há o que guardar
    }
  }
  return Array.from(achados, ([id, nome]) => ({ id, nome }));
}

export async function guardarContasAds(storeId: string, t: TokenAds, contas: { id: string; nome: string }[]) {
  if (!contas.length) throw new Error("A autorização não trouxe nenhuma conta de anúncios.");
  // Moeda, fuso e nome de cada conta (se falhar, a tela completa na primeira leitura)
  const info = new Map<string, { nome: string; moeda: string; fuso: string }>();
  try {
    const d = await chamar<{ list?: Record<string, unknown>[] }>("GET", "/advertiser/info/", t.access_token, {
      query: { advertiser_ids: contas.map((c) => c.id).slice(0, 100), fields: ["name", "currency", "timezone"] },
    });
    for (const x of d.list ?? []) info.set(texto(x.advertiser_id), { nome: texto(x.name), moeda: texto(x.currency), fuso: texto(x.timezone) });
  } catch {
    /* fica sem moeda/fuso por enquanto */
  }
  const admin = supabaseAdmin();
  await admin.from("stores").upsert({ id: storeId, name: "Minha Loja" }, { onConflict: "id", ignoreDuplicates: true });
  const agora = Date.now();
  const linhas = contas.map((c) => ({
    store_id: storeId,
    advertiser_id: c.id,
    advertiser_name: info.get(c.id)?.nome || c.nome || null,
    moeda: info.get(c.id)?.moeda || null,
    fuso: info.get(c.id)?.fuso || null,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: t.expires_in ? new Date(agora + t.expires_in * 1000).toISOString() : null,
    refresh_expires_at: t.refresh_expires_in ? new Date(agora + t.refresh_expires_in * 1000).toISOString() : null,
    escopo: t.scope ?? null,
    connected_at: new Date(agora).toISOString(),
  }));
  const { error } = await admin.from("tiktok_ads_conexoes").upsert(linhas, { onConflict: "store_id,advertiser_id" });
  if (error) throw new Error(error.message);
}

type ContaDB = {
  advertiser_id: string;
  advertiser_name: string | null;
  moeda: string | null;
  fuso: string | null;
  access_token: string;
  refresh_token: string | null;
  expires_at: string | null;
};

async function contaAds(storeId: string, advertiserId: string): Promise<ContaDB | null> {
  const { data } = await supabaseAdmin().from("tiktok_ads_conexoes").select("*").eq("store_id", storeId).eq("advertiser_id", advertiserId).maybeSingle();
  return (data as ContaDB | null) ?? null;
}

// Token válido: se a TikTok informou validade e falta menos de 1 hora, renova antes (tokens de ADS em geral não vencem)
async function tokenAds(storeId: string, c: ContaDB): Promise<string> {
  const vence = c.expires_at ? Date.parse(c.expires_at) : NaN;
  if (!Number.isFinite(vence) || vence - Date.now() > 3600_000 || !c.refresh_token) return c.access_token;
  const cred = credenciaisAds();
  if (!cred) return c.access_token;
  const d = await chamar<TokenAds>("POST", "/oauth2/refresh_token/", null, { corpo: { app_id: cred.id, secret: cred.secret, refresh_token: c.refresh_token } });
  if (!d.access_token) throw new Error("A TikTok não renovou o acesso. Toque em Conectar de novo.");
  await supabaseAdmin()
    .from("tiktok_ads_conexoes")
    .update({
      access_token: d.access_token,
      refresh_token: d.refresh_token ?? c.refresh_token,
      expires_at: d.expires_in ? new Date(Date.now() + d.expires_in * 1000).toISOString() : null,
    })
    .eq("store_id", storeId)
    .eq("access_token", c.access_token);
  return d.access_token;
}

// ---------- leitura (relatório do GMV Max, campanhas, saldo) ----------

// Combinações que o relatório do GMV Max pode aceitar. Começa pela mais completa e desce até a básica; o que funcionou
// fica guardado (enquanto a instância do servidor viver) para a próxima leitura já começar por ali.
const METRICAS: string[][] = [
  ["campaign_name", "operation_status", "roas_bid", "max_delivery_budget", "cost", "net_cost", "orders", "cost_per_order", "gross_revenue", "roi"],
  ["campaign_name", "operation_status", "cost", "orders", "gross_revenue", "roi"],
  ["cost", "orders", "gross_revenue"],
];
const FILTROS: { nome: string; filtering?: Record<string, unknown> }[] = [
  { nome: "tipos PRODUCT_GMV_MAX+LIVE_GMV_MAX", filtering: { gmv_max_promotion_types: ["PRODUCT_GMV_MAX", "LIVE_GMV_MAX"] } },
  { nome: "tipos PRODUCT+LIVE", filtering: { gmv_max_promotion_types: ["PRODUCT", "LIVE"] } },
  { nome: "sem filtro" },
];
const COMBOS = METRICAS.flatMap((m, mi) => FILTROS.map((f, fi) => ({ m, mi, f, fi })));
let comboQueFunciona = 0;

async function relatorioGmv(token: string, advertiserId: string, loja: { id: string; nome: string }, de: string, ate: string, d: Diario): Promise<NumerosCampanha[] | undefined> {
  for (let k = 0; k < COMBOS.length; k++) {
    const i = (comboQueFunciona + k) % COMBOS.length;
    const c = COMBOS[i];
    const rotulo = `GET /gmv_max/report/get/ loja ${loja.id} ${de}${de === ate ? "" : ` a ${ate}`} [métricas ${c.mi + 1}/${METRICAS.length}, ${c.f.nome}]`;
    const linhas = await tentar(
      d,
      rotulo,
      async () => {
        const todas: LinhaRelatorio[] = [];
        for (let page = 1; page <= 5; page++) {
          const r = await chamar<{ list?: LinhaRelatorio[]; page_info?: { total_page?: number } }>("GET", "/gmv_max/report/get/", token, {
            query: { advertiser_id: advertiserId, store_ids: [loja.id], dimensions: ["campaign_id"], metrics: c.m, start_date: de, end_date: ate, filtering: c.f.filtering, page, page_size: 100 },
          });
          todas.push(...(r.list ?? []));
          if (!(r.list ?? []).length || page >= Number(r.page_info?.total_page ?? 1)) break;
        }
        return todas;
      },
      (v) => `${v.length} linha(s)`
    );
    if (linhas) {
      comboQueFunciona = i;
      return linhas.map((l) => lerLinhaRelatorio(l, loja.nome)).filter((x): x is NumerosCampanha => !!x);
    }
    if (d.parar) return undefined; // acesso recusado ou sem rede: as outras combinações dariam o mesmo erro
  }
  return undefined;
}

// Lista de campanhas da conta (nome, status e orçamento). Com o filtro "só GMV Max" a lista é confiável para mostrar
// também campanhas sem movimento; sem filtro, ela só serve para completar o nome/status do que já está no relatório.
async function listarCampanhas(token: string, advertiserId: string, d: Diario): Promise<{ itens: ItemLista[]; completa: boolean } | undefined> {
  const variantes: { nome: string; completa: boolean; filtering?: Record<string, unknown> }[] = [
    { nome: "só GMV Max", completa: true, filtering: { gmv_max_promotion_types: ["PRODUCT_GMV_MAX", "LIVE_GMV_MAX"] } },
    { nome: "sem filtro", completa: false },
  ];
  for (const v of variantes) {
    const itens = await tentar(
      d,
      `GET /campaign/get/ [${v.nome}]`,
      async () => {
        const todos: ItemLista[] = [];
        for (let page = 1; page <= 3; page++) {
          const r = await chamar<{ list?: Record<string, unknown>[]; page_info?: { total_page?: number } }>("GET", "/campaign/get/", token, {
            query: { advertiser_id: advertiserId, filtering: v.filtering, page, page_size: 100 },
          });
          for (const x of r.list ?? []) {
            const it = lerItemLista(x);
            if (it) todos.push(it);
          }
          if (!(r.list ?? []).length || page >= Number(r.page_info?.total_page ?? 1)) break;
        }
        return todos;
      },
      (x) => `${x.length} campanha(s)`
    );
    if (itens) return { itens, completa: v.completa };
  }
  return undefined;
}

export async function montarResumo(storeId: string, advertiserId: string, periodo: PeriodoId): Promise<ResumoAds> {
  const conta = await contaAds(storeId, advertiserId);
  if (!conta) throw new Error("Essa conta de anúncios não está conectada. Toque em Conectar.");
  const token = await tokenAds(storeId, conta);
  const d: Diario = { linhas: [], acesso: false, parar: false };
  const avisos: string[] = [];

  // 1) Conta: nome, moeda, fuso e saldo
  let info = await tentar(
    d,
    "GET /advertiser/info/",
    () => chamar<{ list?: Record<string, unknown>[] }>("GET", "/advertiser/info/", token, { query: { advertiser_ids: [advertiserId], fields: ["name", "currency", "timezone", "balance", "status"] } }),
    (v) => `${v.list?.length ?? 0} conta(s)`
  );
  if (!info) info = await tentar(d, "GET /advertiser/info/ [campos padrão]", () => chamar<{ list?: Record<string, unknown>[] }>("GET", "/advertiser/info/", token, { query: { advertiser_ids: [advertiserId] } }), (v) => `${v.list?.length ?? 0} conta(s)`);
  const it = info?.list?.[0] ?? {};
  const moeda = texto(it.currency) || conta.moeda || "BRL";
  const fuso = texto(it.timezone) || conta.fuso || "";
  const nome = texto(it.name) || conta.advertiser_name || advertiserId;
  const status = texto(it.status);
  let saldo = numero(it.balance);
  d.linhas.unshift(`Conta ${advertiserId} · ${moeda} · fuso ${fuso || "não informado (usei Brasília)"}`);

  if (info) {
    await supabaseAdmin()
      .from("tiktok_ads_conexoes")
      .update({ advertiser_name: nome, moeda, fuso: fuso || null, last_synced_at: new Date().toISOString() })
      .eq("store_id", storeId)
      .eq("advertiser_id", advertiserId);
  }

  // Saldo por outro caminho (Business Center), se a conta não informou
  if (saldo == null && info) {
    const bcs = await tentar(d, "GET /bc/get/", () => chamar<{ list?: { bc_info?: { bc_id?: unknown } }[] }>("GET", "/bc/get/", token), (v) => `${v.list?.length ?? 0} Business Center(s)`);
    for (const b of (bcs?.list ?? []).slice(0, 3)) {
      const bcId = texto(b.bc_info?.bc_id);
      if (!bcId) continue;
      const r = await tentar(d, `GET /advertiser/balance/get/ [BC ${bcId}]`, () => chamar<unknown>("GET", "/advertiser/balance/get/", token, { query: { bc_id: bcId } }));
      const s = r ? saldoDaResposta(r, advertiserId) : null;
      if (s != null) {
        saldo = s;
        d.linhas.push(`      saldo lido pelo Business Center ${bcId}`);
        break;
      }
    }
  }

  const hoje = diaNoFuso(fuso);
  const intervalo = intervaloAds(periodo, hoje);

  // 2) Lojas do GMV Max e lista de campanhas (ao mesmo tempo)
  const [lj, lista] = await Promise.all([
    tentar(d, "GET /gmv_max/store/list/", () => chamar<{ store_list?: Record<string, unknown>[]; list?: Record<string, unknown>[] }>("GET", "/gmv_max/store/list/", token, { query: { advertiser_id: advertiserId } }), (v) => `${(v.store_list ?? v.list ?? []).length} loja(s)`),
    listarCampanhas(token, advertiserId, d),
  ]);
  let lojas = (lj?.store_list ?? lj?.list ?? []).map((x) => ({ id: texto(x.store_id), nome: texto(x.store_name) })).filter((x) => x.id).map((x) => ({ id: x.id, nome: x.nome || x.id }));
  if (!lojas.length) {
    // A TikTok não listou as lojas: tenta com as lojas da TikTok Shop já conectadas no app
    const { data } = await supabaseAdmin().from("tiktok_connections").select("shop_id, shop_name, store_name").eq("store_id", storeId);
    lojas = ((data ?? []) as { shop_id: string; shop_name: string | null; store_name: string | null }[]).map((x) => ({ id: String(x.shop_id), nome: x.store_name || x.shop_name || String(x.shop_id) }));
    if (lojas.length) d.linhas.push(`      sem lojas na lista do GMV Max: usei as lojas conectadas no app (${lojas.map((x) => x.id).join(", ")})`);
  }

  // 3) Relatório do GMV Max: hoje e, se for outro, o período escolhido
  const dias = periodo === "hoje" ? [{ de: hoje, ate: hoje }] : [{ de: hoje, ate: hoje }, intervalo];
  const lidos = await Promise.all(dias.map((x) => Promise.all(lojas.map((l) => relatorioGmv(token, advertiserId, l, x.de, x.ate, d)))));
  const juntar = (porLoja: (NumerosCampanha[] | undefined)[]) => (lojas.length && porLoja.every(Boolean) ? (porLoja.flat() as NumerosCampanha[]) : undefined);
  const linhasHoje = juntar(lidos[0]);
  const linhasPeriodo = periodo === "hoje" ? linhasHoje : juntar(lidos[1]);

  const campanhas = juntarCampanhas({ lista: lista?.itens ?? [], linhas: linhasPeriodo ?? [], relatorioOk: !!linhasPeriodo, listaCompleta: !!lista?.completa });
  const totaisHoje = linhasHoje ? somarCampanhas(juntarCampanhas({ lista: [], linhas: linhasHoje, relatorioOk: true, listaCompleta: false })) : null;
  const totaisPeriodo = linhasPeriodo ? somarCampanhas(campanhas) : null;

  if (!info && d.acesso) avisos.push("A TikTok recusou o acesso a esta conta (permissão ou conexão vencida). Toque em “Conectar de novo”.");
  else if (!info) avisos.push("Não consegui ler os dados da conta de anúncios. Veja o relatório técnico.");
  if (info && saldo == null) avisos.push("A TikTok não informou o saldo desta conta.");
  if (!lojas.length) avisos.push("A TikTok não listou nenhuma loja para o GMV Max nesta conta. A conta de anúncios, a conta TikTok e a loja precisam estar no mesmo Business Center.");
  else if (!linhasHoje || !linhasPeriodo) avisos.push("Não consegui ler o relatório do GMV Max (gasto, pedidos e ROAS). Veja o relatório técnico.");
  if (!lista && info) avisos.push("Não consegui ler a lista de campanhas (nomes e status).");

  return {
    conta: { advertiser_id: advertiserId, nome, moeda, fuso, status, saldo },
    hoje,
    periodo: { id: periodo, ...intervalo },
    totaisHoje,
    totaisPeriodo,
    campanhas,
    lojas,
    avisos,
    tecnico: d.linhas,
    geradoEm: new Date().toISOString(),
  };
}

// Pausa ou ativa uma campanha. Só estes dois estados (nunca excluir).
export async function mudarStatusCampanha(storeId: string, advertiserId: string, campaignId: string, acao: "pausar" | "ativar") {
  const conta = await contaAds(storeId, advertiserId);
  if (!conta) throw new Error("Essa conta de anúncios não está conectada. Toque em Conectar.");
  const token = await tokenAds(storeId, conta);
  await chamar("POST", "/campaign/status/update/", token, {
    corpo: { advertiser_id: advertiserId, campaign_ids: [campaignId], operation_status: acao === "pausar" ? "DISABLE" : "ENABLE" },
  });
}

// Teste de conexão de uma conta de anúncios (tela de conexões): só lê os dados da conta.
export async function sondarContaAds(storeId: string, advertiserId: string): Promise<{ estado: "ok" | "sem_permissao" | "reconectar" | "erro"; tecnico: string[]; info?: string }> {
  const d: Diario = { linhas: [], acesso: false, parar: false };
  const conta = await contaAds(storeId, advertiserId);
  if (!conta) return { estado: "reconectar", tecnico: [`Conta de anúncios ${advertiserId} não encontrada`] };
  let token: string;
  try {
    token = await tokenAds(storeId, conta);
  } catch (e) {
    return { estado: "reconectar", tecnico: [`ERRO  renovar o acesso → ${e instanceof Error ? e.message : String(e)}`] };
  }
  const info = await tentar(
    d,
    "GET /advertiser/info/",
    () => chamar<{ list?: Record<string, unknown>[] }>("GET", "/advertiser/info/", token, { query: { advertiser_ids: [advertiserId], fields: ["name", "status", "currency"] } }),
    (v) => `${v.list?.length ?? 0} conta(s)`
  );
  if (info) {
    const it = info.list?.[0] ?? {};
    return { estado: "ok", tecnico: d.linhas, info: texto(it.currency) || undefined };
  }
  return { estado: d.acesso ? "sem_permissao" : "erro", tecnico: d.linhas };
}
