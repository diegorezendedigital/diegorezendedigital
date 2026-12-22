// ADS da Shopee (Shopee Ads). Só leitura. Módulo "ads" da API Open Platform v2:
//   GET /api/v2/ads/get_total_balance                       -> saldo de anúncios (pago + grátis)
//   GET /api/v2/ads/get_all_cpc_ads_daily_performance       -> por dia: expense (gasto), impression, clicks, broad_order, broad_gmv...
//        parâmetros start_date e end_date no formato DD-MM-AAAA
// O app da Shopee precisa ter a permissão do módulo Ads e a loja precisa autorizar de novo depois de o app ganhar a permissão.
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { dataShopeeParaIso, isoParaDataShopee, janelaLeitura, numero, somarIntervalo, type DiaAds, type ResumoCanal } from "@/lib/ads-canal";
import { texto, type PeriodoId } from "@/lib/ads-tiktok";

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

function lerDia(x: Obj): DiaAds | null {
  const data = texto(x.date);
  if (!data) return null;
  const gasto = numero(x.expense);
  if (gasto == null) return null;
  const pedidos = numero(x.broad_order) ?? numero(x.direct_order);
  const receita = numero(x.broad_gmv) ?? numero(x.direct_gmv);
  return { data: dataShopeeParaIso(data), gasto, impressoes: numero(x.impression), cliques: numero(x.clicks), pedidos, receita };
}

// Lista de dias dentro de "response" (a Shopee às vezes devolve a lista direto, às vezes dentro de um objeto).
export function diasDaRespostaShopee(resp: unknown): DiaAds[] {
  const itens: unknown[] = Array.isArray(resp) ? resp : ehObj(resp) ? ((Object.keys(resp).map((k) => resp[k]).find(Array.isArray) as unknown[] | undefined) ?? []) : [];
  return itens.filter(ehObj).map(lerDia).filter(Boolean) as DiaAds[];
}

export async function resumoShopee(storeId: string, shopId: string, periodo: PeriodoId, hoje: string): Promise<ResumoCanal> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) throw new Error("Essa loja da Shopee não está conectada.");
  const { data: c } = await supabaseAdmin().from("shopee_connections").select("shop_name, store_name").eq("store_id", storeId).eq("shop_id", shopId).maybeSingle();
  const nome = (c?.store_name as string | null) || (c?.shop_name as string | null) || shopId;
  const j = janelaLeitura(hoje, periodo);
  const tecnico: string[] = [`Loja ${shopId} · janela ${j.de} a ${j.ate}`];
  const avisos: string[] = [];
  let acesso = false;

  const chamar = async <T>(rotulo: string, caminho: string, params: Record<string, string | number>, resumo: (v: T) => string): Promise<T | undefined> => {
    try {
      const v = await shopeeGet<T>(token, shopId, caminho, params);
      tecnico.push(`OK   GET ${rotulo} · ${resumo(v)}`);
      return v;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/permission|auth|access|token|scope/i.test(msg)) acesso = true;
      tecnico.push(`FALHOU GET ${rotulo} · ${msg}`);
      return undefined;
    }
  };

  const [saldoR, diarioR] = await Promise.all([
    chamar<{ response?: Obj }>("/api/v2/ads/get_total_balance", "/api/v2/ads/get_total_balance", {}, (v) => `campos: ${ehObj(v.response) ? Object.keys(v.response).join(", ") : "—"}`),
    chamar<{ response?: unknown }>(
      "/api/v2/ads/get_all_cpc_ads_daily_performance",
      "/api/v2/ads/get_all_cpc_ads_daily_performance",
      { start_date: isoParaDataShopee(j.de), end_date: isoParaDataShopee(j.ate) },
      (v) => `${diasDaRespostaShopee(v.response).length} dia(s)`
    ),
  ]);

  const saldo = ehObj(saldoR?.response) ? numero(saldoR?.response.total_balance) ?? numero(saldoR?.response.balance) : null;
  const diario = diarioR ? diasDaRespostaShopee(diarioR.response).sort((a, b) => (a.data < b.data ? -1 : 1)) : [];

  if (!diarioR) {
    avisos.push(
      acesso
        ? "A Shopee recusou o acesso aos anúncios. O app precisa ter a permissão do módulo Ads e a loja precisa ser autorizada de novo em Integrações."
        : "Não consegui ler o desempenho dos anúncios da Shopee. Veja o relatório técnico."
    );
  } else if (!diario.length) {
    avisos.push("A Shopee respondeu sem nenhum dia de anúncios nesta janela (talvez sem campanhas ativas).");
  }
  if (!saldoR) avisos.push("Não consegui ler o saldo de anúncios da Shopee.");

  return {
    canal: "shopee",
    conta: { id: shopId, nome, moeda: "BRL", saldo: saldo ?? null },
    hoje,
    periodo: { id: periodo, ...j.periodo },
    mesDe: j.mesDe,
    dia: diarioR ? somarIntervalo(diario, hoje, hoje) : null,
    mes: diarioR ? somarIntervalo(diario, j.mesDe, hoje) : null,
    periodoTotais: diarioR ? somarIntervalo(diario, j.periodo.de, j.periodo.ate) : null,
    diario,
    campanhas: [],
    avisos,
    tecnico,
    geradoEm: new Date().toISOString(),
  };
}
