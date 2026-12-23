// ADS da Shopee (Shopee Ads). Só leitura. Módulo "ads" da API Open Platform v2 (referência oficial e "Shopee On-Platform
// Ads API Guide", conferidos por integrações que leem lojas brasileiras em produção):
//   GET  /api/v2/ads/get_total_balance                   -> response.total_balance (saldo de anúncios, pago + grátis)
//   GET  /api/v2/ads/get_all_cpc_ads_daily_performance   -> por dia: date (DD-MM-AAAA), expense, impression, clicks,
//        broad_order, broad_gmv, direct_*. start_date/end_date em DD-MM-AAAA, no máximo 1 mês por chamada, até 6 meses
//        atrás e início DIFERENTE do fim. error_not_found = sem dado no período.
//   POST /api/v2/ads/get_gms_campaign_performance        -> GMV Max: só o agregado do período (response.report.expense...).
//        Aceita início igual ao fim, até 3 meses. A Shopee separa o GMV Max dos anúncios CPC; a soma dos dois fica
//        na composição (partes) para conferir com a Central do Vendedor.
// Sem a permissão de Ads no app (ou com a loja autorizada antes de o app ganhar a permissão) a Shopee responde
// error_permission / error_api_permission; a loja precisa autorizar de novo depois de o app ganhar a permissão.
import { shopeeGet, shopeePost, tokenShopee } from "@/lib/server/shopee";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import {
  blocosDatas,
  dataShopeeParaIso,
  isoParaDataShopee,
  janelaLeitura,
  numero,
  somarIntervalo,
  somarMetricas,
  unirDias,
  vazio,
  type DiaAds,
  type MetricasAds,
  type ParteGasto,
  type ResumoCanal,
} from "@/lib/ads-canal";
import { diaNoFuso, somarDias, texto, type PeriodoId } from "@/lib/ads-tiktok";
import type { SondaAds } from "@/lib/ads-conexoes";

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

const CPC = "/api/v2/ads/get_all_cpc_ads_daily_performance";
const GMS = "/api/v2/ads/get_gms_campaign_performance";
const SALDO = "/api/v2/ads/get_total_balance";

// Como a Shopee recusou (pelo texto do erro, que traz o código entre colchetes)
const PERMISSAO = /error_permission|error_api_permission|permission_denied|no permission|not authori[sz]ed|unauthori[sz]ed/i;
const ACESSO = /invalid_access_token|invalid access_token|invalid_acceess_token|access_token|error_auth|token expired|refresh_token/i;
const SEM_DADO = /error_not_found|not_found|not found|no data|not_exist|not exist/i;
const SEM_GMV_MAX = /error_not_found|not_found|not found|not_exist|not exist|no.?campaign|eligib|not_open|not open|whitelist/i;

const msgDe = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 300);

function lerDia(x: Obj): DiaAds | null {
  const data = texto(x.date);
  if (!data) return null;
  const gasto = numero(x.expense);
  if (gasto == null) return null;
  return {
    data: dataShopeeParaIso(data),
    gasto,
    impressoes: numero(x.impression),
    cliques: numero(x.clicks),
    pedidos: numero(x.broad_order) ?? numero(x.direct_order),
    receita: numero(x.broad_gmv) ?? numero(x.direct_gmv),
  };
}

// Lista de dias dentro de "response" (a Shopee às vezes devolve a lista direto, às vezes dentro de um objeto).
export function diasDaRespostaShopee(resp: unknown): DiaAds[] {
  const itens: unknown[] = Array.isArray(resp) ? resp : ehObj(resp) ? ((Object.keys(resp).map((k) => resp[k]).find(Array.isArray) as unknown[] | undefined) ?? []) : [];
  return itens.filter(ehObj).map(lerDia).filter((d): d is DiaAds => !!d);
}

function lerGms(resp: unknown): MetricasAds {
  const r = ehObj(resp) ? (ehObj(resp.report) ? resp.report : resp) : {};
  return { gasto: numero(r.expense) ?? 0, impressoes: numero(r.impression), cliques: numero(r.clicks), pedidos: numero(r.broad_order) ?? numero(r.direct_order), receita: numero(r.broad_gmv) ?? numero(r.direct_gmv) };
}

type Leitor = {
  tecnico: string[];
  permissao: boolean; // a Shopee recusou por falta de permissão
  acessoVencido: boolean;
};

// Desempenho CPC de um intervalo, em blocos de até 30 dias. undefined = algum bloco falhou.
async function lerCpc(l: Leitor, token: string, shopId: string, de: string, ate: string): Promise<DiaAds[] | undefined> {
  const blocos = blocosDatas(de, ate, 30);
  const lidos = await Promise.all(
    blocos.map(async (b) => {
      const rotulo = `GET ${CPC} ${b.de} a ${b.ate}`;
      try {
        const v = await shopeeGet<{ response?: unknown }>(token, shopId, CPC, { start_date: isoParaDataShopee(b.de), end_date: isoParaDataShopee(b.ate) });
        const dias = diasDaRespostaShopee(v.response);
        l.tecnico.push(`OK   ${rotulo} · ${dias.length} dia(s)`);
        return dias;
      } catch (e) {
        const msg = msgDe(e);
        if (SEM_DADO.test(msg) && !PERMISSAO.test(msg)) {
          l.tecnico.push(`OK   ${rotulo} · sem anúncios no período (${msg})`);
          return [] as DiaAds[];
        }
        if (PERMISSAO.test(msg)) l.permissao = true;
        else if (ACESSO.test(msg)) l.acessoVencido = true;
        l.tecnico.push(`FALHOU ${rotulo} · ${msg}`);
        return undefined;
      }
    })
  );
  if (lidos.some((x) => x === undefined)) return undefined;
  return unirDias(lidos as DiaAds[][]).filter((d) => d.data >= de && d.data <= ate);
}

// GMV Max de um intervalo (agregado). null = falhou; zero = a loja não tem GMV Max.
async function lerGmvMax(l: Leitor, token: string, shopId: string, de: string, ate: string): Promise<MetricasAds | null> {
  const rotulo = `POST ${GMS} ${de}${de === ate ? "" : ` a ${ate}`}`;
  try {
    const v = await shopeePost<{ response?: unknown }>(token, shopId, GMS, { start_date: isoParaDataShopee(de), end_date: isoParaDataShopee(ate) });
    const m = lerGms(v.response);
    l.tecnico.push(`OK   ${rotulo} · gasto ${m.gasto.toFixed(2)}`);
    return m;
  } catch (e) {
    const msg = msgDe(e);
    if (SEM_GMV_MAX.test(msg) && !PERMISSAO.test(msg)) {
      l.tecnico.push(`OK   ${rotulo} · sem GMV Max (${msg})`);
      return vazio();
    }
    l.tecnico.push(`FALHOU ${rotulo} · ${msg}`);
    return null;
  }
}

const somar = (a: MetricasAds | null, b: MetricasAds | null): MetricasAds | null => (a == null ? null : b == null ? a : somarMetricas([a, b]));

export async function resumoShopee(storeId: string, shopId: string, periodo: PeriodoId, hoje: string): Promise<ResumoCanal> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) throw new Error("Essa loja da Shopee não está conectada.");
  const { data: c } = await supabaseAdmin().from("shopee_connections").select("shop_name, store_name").eq("store_id", storeId).eq("shop_id", shopId).maybeSingle();
  const nome = (c?.store_name as string | null) || (c?.shop_name as string | null) || shopId;
  const j = janelaLeitura(hoje, periodo);
  const l: Leitor = { tecnico: [`Loja ${shopId} · janela ${j.de} a ${j.ate}`], permissao: false, acessoVencido: false };
  const avisos: string[] = [];

  // GMV Max: hoje, mês e período (sem repetir intervalos iguais)
  const intervalos = [
    { chave: "dia", de: hoje, ate: hoje },
    { chave: "mes", de: j.mesDe, ate: hoje },
    { chave: "periodo", de: j.periodo.de, ate: j.periodo.ate },
  ];
  const unicos = intervalos.filter((x, i) => intervalos.findIndex((y) => y.de === x.de && y.ate === x.ate) === i);

  const [saldoR, diario, gmsLidos] = await Promise.all([
    shopeeGet<{ response?: Obj }>(token, shopId, SALDO, {})
      .then((v) => {
        l.tecnico.push(`OK   GET ${SALDO} · campos: ${ehObj(v.response) ? Object.keys(v.response).join(", ") : "—"}`);
        return v;
      })
      .catch((e) => {
        const msg = msgDe(e);
        if (PERMISSAO.test(msg)) l.permissao = true;
        l.tecnico.push(`FALHOU GET ${SALDO} · ${msg}`);
        return undefined;
      }),
    lerCpc(l, token, shopId, j.de, j.ate),
    Promise.all(unicos.map((x) => lerGmvMax(l, token, shopId, x.de, x.ate))),
  ]);
  const gmsDe = (chave: string): MetricasAds | null => {
    const it = intervalos.find((x) => x.chave === chave)!;
    return gmsLidos[unicos.findIndex((y) => y.de === it.de && y.ate === it.ate)];
  };
  const gms = { dia: gmsDe("dia"), mes: gmsDe("mes"), periodo: gmsDe("periodo") };

  const saldo = ehObj(saldoR?.response) ? numero(saldoR?.response.total_balance) ?? numero(saldoR?.response.balance) : null;
  const dias = diario ?? [];
  const cpc = diario
    ? { dia: somarIntervalo(dias, hoje, hoje), mes: somarIntervalo(dias, j.mesDe, hoje), periodo: somarIntervalo(dias, j.periodo.de, j.periodo.ate) }
    : { dia: null, mes: null, periodo: null };

  const usaGms = [gms.dia, gms.mes, gms.periodo].some((m) => m != null && m.gasto > 0);
  const partes: ParteGasto[] | undefined = usaGms
    ? [
        { nome: "Anúncios CPC", dia: cpc.dia?.gasto ?? null, mes: cpc.mes?.gasto ?? null, periodo: cpc.periodo?.gasto ?? null },
        { nome: "GMV Max", dia: gms.dia?.gasto ?? null, mes: gms.mes?.gasto ?? null, periodo: gms.periodo?.gasto ?? null },
      ]
    : undefined;
  if (usaGms) l.tecnico.push("     total = anúncios CPC + GMV Max (conferir com a Central do Vendedor)");

  if (!diario) {
    avisos.push(
      l.permissao
        ? "A Shopee não liberou a leitura dos anúncios desta loja. Reautorize a loja em Integrações; se o aviso continuar, a liberação de Ads da Shopee para o sistema ainda está pendente."
        : l.acessoVencido
          ? "O acesso a esta loja venceu. Reautorize a loja em Integrações."
          : "Não consegui ler o desempenho dos anúncios da Shopee agora. Tente de novo; se continuar, copie o relatório técnico."
    );
  } else if (!dias.length && !usaGms) {
    avisos.push("A Shopee não mostrou gasto com anúncios nesta janela.");
  }
  if (diario && [gms.dia, gms.mes, gms.periodo].some((m) => m == null)) avisos.push("Não consegui ler o GMV Max desta loja; se você usa GMV Max, o total pode estar menor.");
  if (!saldoR && diario) avisos.push("Não consegui ler o saldo de anúncios da Shopee.");

  return {
    canal: "shopee",
    conta: { id: shopId, nome, moeda: "BRL", saldo: saldo ?? null },
    hoje,
    periodo: { id: periodo, ...j.periodo },
    mesDe: j.mesDe,
    dia: somar(cpc.dia, gms.dia),
    mes: somar(cpc.mes, gms.mes),
    periodoTotais: somar(cpc.periodo, gms.periodo),
    diario: dias,
    campanhas: [],
    partes,
    avisos,
    tecnico: l.tecnico,
    geradoEm: new Date().toISOString(),
  };
}

// ---------- teste de conexão (tela de conexões) ----------

export async function sondarShopee(storeId: string, shopId: string): Promise<SondaAds> {
  const l: Leitor = { tecnico: [], permissao: false, acessoVencido: false };
  let token: string | null = null;
  try {
    token = await tokenShopee(storeId, shopId);
  } catch (e) {
    l.tecnico.push(`FALHOU renovar o acesso da loja · ${msgDe(e)}`);
    return { estado: "reconectar", tecnico: l.tecnico };
  }
  if (!token) return { estado: "reconectar", tecnico: ["Loja sem acesso salvo"] };
  const hoje = diaNoFuso("America/Sao_Paulo");
  const [saldo, dias] = await Promise.all([
    shopeeGet<{ response?: Obj }>(token, shopId, SALDO, {})
      .then((v) => {
        const s = ehObj(v.response) ? numero(v.response.total_balance) : null;
        l.tecnico.push(`OK   GET ${SALDO} · saldo ${s == null ? "—" : s.toFixed(2)}`);
        return s;
      })
      .catch((e) => {
        const msg = msgDe(e);
        if (PERMISSAO.test(msg)) l.permissao = true;
        else if (ACESSO.test(msg)) l.acessoVencido = true;
        l.tecnico.push(`FALHOU GET ${SALDO} · ${msg}`);
        return undefined;
      }),
    lerCpc(l, token, shopId, somarDias(hoje, -1), hoje),
  ]);
  // Recusa por permissão em qualquer chamada vale mais que um "sem dado" da outra
  if (l.permissao) return { estado: "sem_permissao", tecnico: l.tecnico };
  if (dias) return { estado: "ok", tecnico: l.tecnico, info: saldo != null ? `saldo de anúncios R$ ${saldo.toFixed(2).replace(".", ",")}` : undefined };
  if (l.acessoVencido) return { estado: "reconectar", tecnico: l.tecnico };
  return { estado: "erro", tecnico: l.tecnico };
}
