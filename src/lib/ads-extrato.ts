// ADS no extrato financeiro da TikTok: acha os campos que falam de anúncio (tarifa do GMV Max, comissão de ADS paga ao criador)
// e soma o valor de cada um. Função pura (sem rede): a tela "Anúncios (ADS)" usa e o teste confere com respostas de exemplo.

type Bruto = Record<string, unknown>;

// Nome do campo com "ad"/"ads" como palavra (affiliate_ads_commission_amount, gmv_max_ad_fee_amount), GMV Max, advertising ou Spark.
const CAMPO_ADS = /(^|_)ads?(_|$)|gmv_?max|advert|spark/i;
// Taxas, moeda, imposto e retenção de imposto de renda não são o valor do anúncio.
const NAO_E_VALOR = /(^|_)(rate|percent|percentage|ratio|currency|tax|pit)(_|$)/i;

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export const ehCampoDeAds = (nome: string) => CAMPO_ADS.test(nome) && !NAO_E_VALOR.test(nome);

// Soma, por nome de campo de ADS, os valores achados em qualquer parte do registro. O valor vem em texto ("12.34") ou como objeto { amount }.
// Um campo que veio com 0 também entra (com soma 0): é assim que se sabe que a TikTok informa o campo mesmo sem anúncio no pedido.
export function valoresDeAds(v: unknown, acc: Map<string, number> = new Map(), prof = 0): Map<string, number> {
  if (!v || typeof v !== "object" || prof > 8) return acc;
  if (Array.isArray(v)) {
    v.forEach((x) => valoresDeAds(x, acc, prof + 1));
    return acc;
  }
  for (const [k, x] of Object.entries(v as Bruto)) {
    const ads = ehCampoDeAds(k);
    if (x && typeof x === "object") {
      const o = x as Bruto;
      if (ads && !Array.isArray(x) && (o.amount !== undefined || o.value !== undefined)) acc.set(k, (acc.get(k) ?? 0) + Math.abs(num(o.amount ?? o.value)));
      else valoresDeAds(x, acc, prof + 1);
    } else if (ads) acc.set(k, (acc.get(k) ?? 0) + Math.abs(num(x)));
  }
  return acc;
}
