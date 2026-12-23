import { getAccessToken, mlGet, taxaDoAnuncio } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import { registrosCom } from "@/lib/server/tiktok-pedidos";
import type { Extrato, LinhaExtrato, RespostaExtrato, TipoLinhaExtrato } from "@/lib/extrato";

// Busca no marketplace o extrato real de um pedido, linha por linha, para o painel do pedido.
// Só lê: nada é gravado. Mensagens de falha são para o cliente; o detalhe técnico vai para o log do servidor.

type Falha = Extract<RespostaExtrato, { ok: false }>;
const falha = (motivo: Falha["motivo"], mensagem: string): Falha => ({ ok: false, motivo, mensagem });
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (v: number) => Math.round(v * 100) / 100;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pctTxt = (v: number) => `${(Math.round(v * 10) / 10).toLocaleString("pt-BR")}%`;
const soma = (l: LinhaExtrato[]) => r2(l.reduce((t, x) => t + x.valor, 0));

// ---------- Mercado Livre: tarifa de venda do pedido + tabela de tarifas do ML para separar percentual e custo fixo ----------

const TIPO_ANUNCIO: Record<string, string> = { gold_special: "Clássico", gold_pro: "Premium", gold_premium: "Premium", gold: "Ouro", silver: "Prata", bronze: "Bronze", free: "Grátis" };

type ItemPedidoML = { quantity?: number; unit_price?: number; sale_fee?: number; listing_type_id?: string; item?: { id?: string; title?: string; category_id?: string } };

export async function extratoML(storeId: string, conta: string, pedidos: string[]): Promise<RespostaExtrato> {
  const token = await getAccessToken(storeId, conta);
  if (!token) return falha("sem_conexao", "A conta do Mercado Livre desta venda não está conectada. Reconecte em Integrações para ver o extrato.");
  const linhas: LinhaExtrato[] = [];
  for (const id of pedidos.slice(0, 10)) {
    let o: { order_items?: ItemPedidoML[] };
    try {
      o = await mlGet<{ order_items?: ItemPedidoML[] }>(token, `/orders/${encodeURIComponent(id)}`);
    } catch (e) {
      console.error("extrato ML", id, e);
      return falha("erro", "O Mercado Livre não devolveu este pedido agora. Tente de novo em instantes.");
    }
    for (const oi of o.order_items ?? []) {
      const q = num(oi.quantity) || 1;
      const unit = num(oi.unit_price);
      const tarifaUnit = num(oi.sale_fee);
      const tipo = oi.listing_type_id ? TIPO_ANUNCIO[oi.listing_type_id] ?? oi.listing_type_id : "";
      const nome = oi.item?.title ? oi.item.title : "Item";
      const tabela = unit > 0 ? await taxaDoAnuncio(token, unit, oi.item?.category_id ?? null, oi.listing_type_id ?? null) : null;
      const fixoUnit = tabela ? Math.min(Math.max(0, tabela.fixo), tarifaUnit) : 0;
      const pctCobrado = unit > 0 ? ((tarifaUnit - fixoUnit) / unit) * 100 : 0;
      const confere = tabela ? Math.abs(tabela.pct - pctCobrado) < 0.15 : true;
      const varios = pedidos.length > 1 || (o.order_items ?? []).length > 1;
      linhas.push({
        rotulo: `Tarifa de venda${tipo ? ` · ${tipo}` : ""}`,
        valor: r2((tarifaUnit - fixoUnit) * q),
        tipo: "comissao",
        detalhe: [
          `${pctTxt(pctCobrado)} sobre ${brl(unit * q)}`,
          tabela && !confere ? `a tabela atual do ML para este anúncio é ${pctTxt(tabela.pct)}` : "",
          varios ? nome : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
      if (fixoUnit > 0) linhas.push({ rotulo: "Custo fixo por unidade", valor: r2(fixoUnit * q), tipo: "fixa", detalhe: `${brl(fixoUnit)} × ${q}${varios ? ` · ${nome}` : ""}` });
      if (!tabela && tarifaUnit > 0)
        linhas[linhas.length - 1].detalhe = `${linhas[linhas.length - 1].detalhe} · sem a tabela do ML agora, a tarifa aparece inteira aqui`;
    }
  }
  if (!linhas.length) return falha("sem_extrato", "O Mercado Livre não informou a tarifa deste pedido.");
  const extrato: Extrato = {
    mp: "mercado_livre",
    situacao: "real",
    fonte:
      "Tarifa de venda informada pelo Mercado Livre no pedido. A separação entre percentual e custo fixo usa a tabela de tarifas do ML para a categoria e o tipo de anúncio do item.",
    linhas,
    total: soma(linhas),
    extras: [],
    resumo: {},
    pedidos: pedidos.slice(0, 10),
  };
  return { ok: true, extrato, gravado: 0 };
}

// ---------- Shopee: extrato do pedido (escrow) ----------

// Campos que entram na conta das taxas (os mesmos que a importação dos pedidos usa). Comissão e taxa de serviço vêm à parte:
// a Shopee manda a bruta e a líquida (net_..., depois dos rebates); vale a líquida quando existe.
const CAMPOS_SHOPEE: [string, string, TipoLinhaExtrato][] = [
  ["seller_transaction_fee", "Taxa de transação", "servico"],
  ["credit_card_transaction_fee", "Taxa de cartão de crédito", "servico"],
  ["voucher_from_seller", "Cupom de desconto pago por você", "outro"],
];
const EXTRAS_SHOPEE: Record<string, string> = {
  seller_coin_cash_back: "Cashback em moedas pago por você",
  campaign_fee: "Taxa de campanha",
  escrow_tax: "Imposto retido",
  final_product_vat_tax: "Imposto sobre o produto",
  final_product_protection: "Proteção do produto",
  order_processing_fee: "Taxa de processamento do pedido",
  seller_order_processing_fee: "Taxa de processamento do pedido",
};
// Valores informativos do extrato (não são taxas cobradas de você): aparecem fora da soma
const INFO_SHOPEE: [string, string, string?][] = [
  ["discount_pix", "Desconto no Pix para o comprador", "não muda a sua comissão"],
  ["pix_discount", "Desconto no Pix para o comprador", "não muda a sua comissão"],
  ["ads_voucher_discount", "Cupom Smart Voucher (Shopee Ads)"],
  ["remaining_voucher", "Voucher restante"],
];
const temValor = (v: unknown) => v !== undefined && v !== null && v !== "";
// Soma um campo do bloco de rebates, que pode vir como objeto ou lista
function somaRebate(bloco: unknown, campo: string): number {
  if (!bloco || typeof bloco !== "object") return 0;
  if (Array.isArray(bloco)) return bloco.reduce((t: number, x) => t + somaRebate(x, campo), 0);
  return Math.abs(num((bloco as Record<string, unknown>)[campo]));
}

export async function extratoShopee(storeId: string, shopId: string, orderSn: string): Promise<RespostaExtrato> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) return falha("sem_conexao", "A loja da Shopee desta venda não está conectada. Reconecte em Integrações para ver o extrato.");
  let r: Record<string, unknown> | undefined;
  try {
    const e = await shopeeGet<{ response?: { order_income?: Record<string, unknown> } }>(token, shopId, "/api/v2/payment/get_escrow_detail", { order_sn: orderSn });
    r = e.response?.order_income;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/not.?found|no.?record|not.?exist|no data/i.test(msg)) return falha("sem_extrato", "A Shopee ainda não liberou o extrato deste pedido. Ele costuma aparecer depois que o pedido é enviado.");
    console.error("extrato Shopee", orderSn, e);
    return falha("erro", "A Shopee não devolveu o extrato agora. Tente de novo em instantes.");
  }
  if (!r) return falha("sem_extrato", "A Shopee ainda não liberou o extrato deste pedido. Ele costuma aparecer depois que o pedido é enviado.");
  const linhas: LinhaExtrato[] = [];
  // Comissão e taxa de serviço: líquidas (o que foi cobrado), com a bruta e o rebate no detalhe
  const rebates = r.seller_product_rebate;
  const liquidaComRebate = (net: string, bruta: string, offset: string, rotulo: string, tipo: TipoLinhaExtrato) => {
    const b = Math.abs(num(r && r[bruta]));
    const temNet = temValor(r && r[net]);
    const v = temNet ? Math.abs(num(r && r[net])) : b;
    const rebate = temNet ? somaRebate(rebates, offset) || Math.max(0, b - v) : 0;
    if (v > 0.004 || b > 0.004)
      linhas.push({ rotulo, valor: r2(v), tipo, ...(rebate > 0.004 ? { detalhe: `bruta ${brl(b)} − rebate da Shopee ${brl(rebate)} = valor líquido cobrado` } : {}) });
  };
  liquidaComRebate("net_commission_fee", "commission_fee", "commission_fee_offset", "Comissão da Shopee", "comissao");
  liquidaComRebate("net_service_fee", "service_fee", "service_fee_offset", "Taxa de serviço", "servico");
  CAMPOS_SHOPEE.forEach(([campo, rotulo, tipo]) => {
    const v = Math.abs(num(r && r[campo]));
    if (v > 0.004) linhas.push({ rotulo, valor: r2(v), tipo });
  });
  const ams = Math.abs(num(r.ams_commission_fee)) || Math.abs(num(r.order_ams_commission_fee));
  if (ams > 0.004) linhas.push({ rotulo: "Comissão do afiliado (Shopee Afiliados)", valor: r2(ams), tipo: "afiliado" });
  // Outros valores com cara de tarifa que a Shopee mandou: aparecem para conferência, fora da soma
  const conhecidos = CAMPOS_SHOPEE.map((c) => c[0]).concat([
    "commission_fee",
    "service_fee",
    "net_commission_fee",
    "net_service_fee",
    "ams_commission_fee",
    "order_ams_commission_fee",
    ...INFO_SHOPEE.map((c) => c[0]),
  ]);
  const extras: LinhaExtrato[] = [];
  INFO_SHOPEE.forEach(([campo, rotulo, detalhe]) => {
    const v = num(r && r[campo]);
    if (Math.abs(v) > 0.004) extras.push({ rotulo, valor: r2(Math.abs(v)), tipo: "outro", ...(detalhe ? { detalhe } : {}) });
  });
  Object.keys(r).forEach((k) => {
    if (conhecidos.indexOf(k) >= 0) return;
    if (!/(fee|commission|cash_back|tax)/i.test(k) || /(shipping|rebate|3pl|_pri$|^buyer_|^original_|^estimated|rate|percent)/i.test(k)) return;
    const v = num(r && r[k]);
    if (Math.abs(v) > 0.004) extras.push({ rotulo: EXTRAS_SHOPEE[k] ?? "Outro valor da Shopee", valor: r2(Math.abs(v)), tipo: "outro", ...(EXTRAS_SHOPEE[k] ? {} : { detalhe: `nome no extrato: ${k}` }) });
  });
  const frete = Math.max(0, num(r.actual_shipping_fee) - num(r.shopee_shipping_rebate) - num(r.buyer_paid_shipping_fee));
  const extrato: Extrato = {
    mp: "shopee",
    situacao: "real",
    fonte: "Extrato do pedido na Shopee (o mesmo do Seller Center). Até o pedido ser concluído, a Shopee ainda pode ajustar estes valores.",
    linhas,
    total: soma(linhas),
    extras,
    resumo: { frete: r2(frete), ...(r.escrow_amount !== undefined && r.escrow_amount !== null ? { repasse: r2(num(r.escrow_amount)) } : {}) },
    pedidos: [orderSn],
  };
  return { ok: true, extrato, gravado: 0 };
}

// ---------- TikTok Shop: extrato liquidado ou, antes disso, o estimado pela TikTok ----------

const ROTULOS_TT: Record<string, string> = {
  platform_commission: "Comissão da plataforma",
  referral_fee: "Comissão por venda",
  transaction_fee: "Taxa de transação",
  credit_card_handling_fee: "Taxa de cartão",
  affiliate_commission: "Comissão do afiliado",
  affiliate_partner_commission: "Comissão do parceiro de afiliados",
  affiliate_ads_commission: "Comissão de anúncio do afiliado",
  sfp_service_fee: "Programa de frete grátis",
  live_specials_fee: "Taxa LIVE Specials",
  live_specials_service_fee: "Taxa LIVE Specials",
  flash_sales_service_fee: "Taxa de oferta relâmpago",
  voucher_xtra_service_fee: "Taxa Voucher Xtra",
  bonus_cashback_service_fee: "Taxa de cashback",
  mall_service_fee: "Taxa do Mall",
  fbt_fulfillment_fee: "Fulfillment (FBT)",
  dt_handling_fee: "Taxa de manuseio",
  vat: "Imposto (VAT)",
};
const IGNORAR_TT = /(rate|percent|ratio|before_pit|deposit|release|withheld)/i;
const TOTAL_TT = /^(est_)?(total_)?(fee_and_tax|fee_tax|fee|tax)_amount$/i;

type Folha = { chave: string; caminho: string[]; valor: number };
function folhas(o: unknown, caminho: string[], saida: Folha[], nivel = 0) {
  if (!o || typeof o !== "object" || nivel > 6) return;
  if (Array.isArray(o)) {
    o.forEach((x) => folhas(x, caminho, saida, nivel + 1));
    return;
  }
  Object.keys(o as Record<string, unknown>).forEach((k) => {
    const v = (o as Record<string, unknown>)[k];
    if (v && typeof v === "object") folhas(v, caminho.concat(k), saida, nivel + 1);
    else if (typeof v !== "boolean" && v !== null && v !== "" && Number.isFinite(Number(v))) saida.push({ chave: k, caminho, valor: Number(v) });
  });
}

function tipoTT(chave: string, caminho: string[]): TipoLinhaExtrato {
  if (caminho.some((c) => /^tax$/i.test(c))) return "imposto";
  if (/(affiliate|creator)/i.test(chave) && /commission/i.test(chave)) return "afiliado";
  if (/(commission|referral)/i.test(chave)) return "comissao";
  return "servico";
}

export async function extratoTikTok(storeId: string, shopId: string, orderId: string, vendidoEm: string | null): Promise<RespostaExtrato> {
  const acesso = await tokenTikTok(storeId, shopId);
  if (!acesso) return falha("sem_conexao", "A loja da TikTok Shop desta venda não está conectada. Reconecte em Integrações para ver o extrato.");
  type Reg = Record<string, unknown>;
  let regs: Reg[] = [];
  let estimado = false;
  try {
    const d = await ttsRequest<Reg>("GET", `/finance/202501/orders/${encodeURIComponent(orderId)}/statement_transactions`, acesso.token, { shopCipher: acesso.cipher });
    regs = registrosCom(d, "settlement_amount").filter((x) => "revenue_amount" in x);
  } catch (e) {
    console.error("extrato TikTok liquidado", orderId, e); // pedido ainda não liquidado: tenta o estimado
  }
  if (!regs.length) {
    const t = vendidoEm ? Math.floor(new Date(vendidoEm).getTime() / 1000) : 0;
    if (t > 0) {
      try {
        const d = await ttsRequest<Reg>("GET", "/finance/202507/orders/unsettled", acesso.token, {
          query: { page_size: 100, sort_field: "order_create_time", sort_order: "ASC", search_time_ge: t - 600, search_time_lt: t + 600 },
          shopCipher: acesso.cipher,
        });
        regs = registrosCom(d, "est_settlement_amount").filter((x) => String(x.order_id) === orderId);
        estimado = true;
      } catch (e) {
        console.error("extrato TikTok estimado", orderId, e);
        return falha("erro", "A TikTok Shop não devolveu o extrato agora. Tente de novo em instantes.");
      }
    }
  }
  if (!regs.length) return falha("sem_extrato", "A TikTok Shop ainda não mostra o extrato deste pedido.");

  const campo = (r: Reg, nomes: string[]) => num(r[nomes.find((c) => c in r) ?? nomes[0]]);
  const totalTaxas = regs.reduce((a, r) => a + campo(r, ["fee_and_tax_amount", "fee_tax_amount", "est_fee_tax_amount", "est_fee_and_tax_amount"]), 0);
  // As linhas do detalhe ficam em objetos "...breakdown" (taxas e impostos); receita e frete ficam de fora
  const todas: Folha[] = [];
  regs.forEach((r) =>
    Object.keys(r).forEach((k) => {
      if (/breakdown/i.test(k) && /(fee|tax)/i.test(k)) folhas(r[k], [k], todas);
    })
  );
  // Campo genérico ("amount") dentro de um objeto com o nome da taxa: vale o nome do objeto
  todas.forEach((f) => {
    if (/^(amount|value|val)$/i.test(f.chave) && f.caminho.length) f.chave = f.caminho[f.caminho.length - 1];
  });
  const uteis = todas.filter((f) => !IGNORAR_TT.test(f.chave) && !TOTAL_TT.test(f.chave) && !/(breakdown|^fee$|^tax$)/i.test(f.chave) && Math.abs(f.valor) > 0.004);
  // Sinal: a TikTok manda as taxas negativas (ou positivas, conforme a versão); o total diz qual é a convenção
  const negativas = totalTaxas !== 0 ? totalTaxas < 0 : uteis.filter((f) => f.valor < 0).length >= uteis.filter((f) => f.valor > 0).length;
  const porChave = new Map<string, LinhaExtrato>();
  uteis.forEach((f) => {
    const base = f.chave.replace(/^est_/, "").replace(/_amount$/, "");
    const chave = `${tipoTT(f.chave, f.caminho)}:${base}`;
    const valor = negativas ? -f.valor : f.valor;
    const atual = porChave.get(chave);
    if (atual) atual.valor = r2(atual.valor + valor);
    else
      porChave.set(chave, {
        rotulo: ROTULOS_TT[base] ?? (tipoTT(f.chave, f.caminho) === "imposto" ? "Imposto" : "Outra taxa da TikTok"),
        valor: r2(valor),
        tipo: tipoTT(f.chave, f.caminho),
        ...(ROTULOS_TT[base] ? {} : { detalhe: `nome no extrato: ${f.chave}` }),
      });
  });
  let linhas = Array.from(porChave.values()).filter((l) => Math.abs(l.valor) > 0.004);
  if (!linhas.length && totalTaxas !== 0) linhas = [{ rotulo: "Taxas e impostos", valor: r2(Math.abs(totalTaxas)), tipo: "servico", detalhe: "a TikTok mandou só o total" }];
  const receita = regs.reduce((a, r) => a + campo(r, ["revenue_amount", "est_revenue_amount"]), 0);
  const frete = Math.abs(regs.reduce((a, r) => a + campo(r, ["shipping_cost_amount", "est_shipping_cost_amount"]), 0));
  const repasse = regs.reduce((a, r) => a + campo(r, ["settlement_amount", "est_settlement_amount"]), 0);
  const extrato: Extrato = {
    mp: "tiktok_shop",
    situacao: estimado ? "estimado" : "real",
    fonte: estimado
      ? "Extrato estimado pela TikTok Shop: o pedido ainda não foi liquidado e os valores podem mudar até lá."
      : "Extrato financeiro do pedido na TikTok Shop, já liquidado.",
    linhas,
    total: soma(linhas),
    extras: [],
    resumo: { ...(receita ? { frete: r2(frete) } : {}), repasse: r2(repasse) },
    pedidos: [orderId],
  };
  return { ok: true, extrato, gravado: 0 };
}
