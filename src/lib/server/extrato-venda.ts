import { getAccessToken, mlGet, taxaDoAnuncio } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import { registrosCom } from "@/lib/server/tiktok-pedidos";
import type { Extrato, LinhaExtrato, RespostaExtrato, SubLinhaExtrato, TipoLinhaExtrato } from "@/lib/extrato";
import { CANAIS, faixaDoPreco } from "@/lib/taxas-publicas";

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

// ---------- Shopee: extrato do pedido (escrow), com os nomes da página Minha Renda ----------

// Outros valores com cara de tarifa que a Shopee mandou: aparecem para conferência, fora da soma
const EXTRAS_SHOPEE: Record<string, string> = {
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

type RegraShopee = { id: string; nome: string; categoria: string; valor: number };

// Motivo de cada regra de taxa de serviço adicional da Shopee, pelo rule_id. A API manda a regra sem nome,
// então o motivo só entra aqui depois de confirmado (pelo suporte da Shopee ou pela Central do Vendedor).
const MOTIVOS_REGRA_SHOPEE: Record<string, string> = {};

// Promoção em que o item foi vendido (escrow items[].promotion_list[].promotion_type), em português
const PROMOCOES_SHOPEE: Record<string, string> = {
  platform_sale: "campanha da Shopee",
  flash_sale: "oferta relâmpago da Shopee",
  brand_flash_sale: "oferta relâmpago de marca",
  in_shop_flash_sale: "oferta relâmpago da loja",
  low_price_promotion: "promoção de preço baixo",
  deep_discount: "desconto profundo",
  seller_discount: "desconto da loja",
  wholesale: "preço de atacado",
  welcome_package_free_gift: "brinde do pacote de boas-vindas",
  synced_promo: "promoção sincronizada",
  platform_streaming_price: "preço de live da Shopee",
  seller_streaming_price: "preço de live da loja",
  exclusive_streamer_price: "preço exclusivo de streamer",
  price_bidding_with_rebate: "disputa de preço com subsídio",
  price_bidding_without_rebate: "disputa de preço sem subsídio",
  seller_advisor_price: "preço sugerido pela Shopee",
  campaign_settlement_price: "preço de campanha",
  platform_exclusive_price: "preço exclusivo da Shopee",
  seller_exclusive_price: "preço exclusivo da loja",
  seller_member_exclusive_sku: "preço para membros da loja",
  bundle_deal: "leve mais por menos",
  add_on_deal_main: "compre junto (item principal)",
  add_on_deal_sub: "compre junto (item adicional)",
};
// Tipos que são só o preço normal do item, sem promoção
const PRECO_NORMAL_SHOPEE = /^(selling_price|item_price|order_sync_price|settlement_price|local_sip_settlement_price)$/;

function promocoesShopee(itens: unknown): string[] {
  if (!Array.isArray(itens)) return [];
  const vistas: string[] = [];
  itens.forEach((it) => {
    if (!it || typeof it !== "object") return;
    const lista = (it as Record<string, unknown>).promotion_list;
    (Array.isArray(lista) ? lista : []).forEach((p) => {
      if (!p || typeof p !== "object") return;
      const tipo = String((p as Record<string, unknown>).promotion_type ?? "").trim();
      if (!tipo || PRECO_NORMAL_SHOPEE.test(tipo)) return;
      const id = String((p as Record<string, unknown>).promotion_id ?? "").trim();
      const texto = `${PROMOCOES_SHOPEE[tipo] ?? tipo}${id && id !== "0" ? ` nº ${id}` : ""}`;
      if (vistas.indexOf(texto) < 0) vistas.push(texto);
    });
  });
  return vistas;
}
// Detalhamento da comissão e da taxa de serviço líquidas (net_*_fee_info_list, só vendedor local do Brasil):
// uma regra por item, com rule_display_name, fee_amount (já depois do ajuste) e, na de serviço, category.
function regrasShopee(bloco: unknown): RegraShopee[] {
  const lista: unknown[] = Array.isArray(bloco) ? bloco : bloco && typeof bloco === "object" ? [bloco] : [];
  return lista
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      id: String(x.rule_id ?? "").trim(),
      nome: String(x.rule_display_name ?? "").trim(),
      categoria: String(x.category ?? "").trim(),
      valor: Math.abs(num(x.fee_amount)),
    }))
    .filter((x) => x.valor > 0.004);
}
// Nome como na página Minha Renda, quando a regra vem com nome; um nome em português passa como está
function nomeRegraServico(r: RegraShopee): string | null {
  const t = `${r.nome} ${r.categoria}`;
  if (/transa/i.test(t)) return "Taxa de transação";
  if (/(per[ _-]?item|item[ _-]?(sold|fee)|fixed[ _-]?fee|por item)/i.test(t)) return "Taxa por item vendido";
  if (/(additional[ _-]?service|servi[cç]o adicional)/i.test(t)) return "Taxa de serviço adicional";
  return r.nome || null;
}

// itens: preço unitário e quantidade de cada item do pedido (para reconhecer a taxa por item vendido)
export async function extratoShopee(
  storeId: string,
  shopId: string,
  orderSn: string,
  vendaTotal: number,
  unidades = 0,
  itens: { preco: number; qtd: number }[] = [],
): Promise<RespostaExtrato> {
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
  const o = r;
  const v = (campo: string) => Math.abs(num(o[campo]));

  // Comissão e taxa de serviço: a líquida (o que foi cobrado), com a bruta e o ajuste por ação comercial no detalhe
  const comBruta = v("commission_fee");
  const comLiq = temValor(o.net_commission_fee) ? v("net_commission_fee") : comBruta;
  const comAjuste = temValor(o.net_commission_fee) ? somaRebate(o.seller_product_rebate, "commission_fee_offset") || Math.max(0, comBruta - comLiq) : 0;
  const servBruta = v("service_fee");
  const servLiq = temValor(o.net_service_fee) ? v("net_service_fee") : servBruta;
  const servAjuste = temValor(o.net_service_fee) ? somaRebate(o.seller_product_rebate, "service_fee_offset") || Math.max(0, servBruta - servLiq) : 0;
  const transacao = v("seller_transaction_fee");
  const cartao = v("credit_card_transaction_fee");
  const cupom = v("voucher_from_seller");
  const moedas = v("seller_coin_cash_back");
  const ams = v("ams_commission_fee") || v("order_ams_commission_fee");
  const frete = Math.max(0, num(o.actual_shipping_fee) - num(o.shopee_shipping_rebate) - num(o.buyer_paid_shipping_fee));
  const recebe = temValor(o.escrow_amount) ? num(o.escrow_amount) : null;

  // A taxa de serviço líquida já inclui a transação quando a conta só fecha com a renda do pedido sem somá-la de novo
  const semTransacao = comLiq + servLiq + cupom + moedas + ams;
  const fecha = (t: number) => recebe !== null && vendaTotal > 0 && Math.abs(vendaTotal - t - frete - recebe) <= 0.05;
  const regrasServ = regrasShopee(o.net_service_fee_info_list);
  const regrasCom = regrasShopee(o.net_commission_fee_info_list);
  // A Shopee manda as regras da taxa de serviço sem nome (rule_display_name vazio, category "Other Categories"):
  // cada uma é reconhecida pelo valor. A transação é igual a seller_transaction_fee; a por item é a taxa fixa da
  // tabela da Shopee para o preço de cada item (até metade do preço; vendedor CPF paga R$ 3 a mais); o que sobra
  // é taxa de serviço adicional (campanhas, como a Campanha Destaque).
  const canalShopee = CANAIS.find((c) => c.id === "shopee");
  const fixaDosItens = (extra: number) =>
    itens.reduce((t, it) => {
      const f = canalShopee ? faixaDoPreco(canalShopee, it.preco).fixa : 0;
      return t + (typeof f === "number" ? Math.min(f + extra, it.preco / 2) : 0) * it.qtd;
    }, 0);
  const porItemEsperado = itens.length ? [r2(fixaDosItens(0)), r2(fixaDosItens(3))] : [];
  let usouTransacao = false;
  let usouItem = false;
  const rotulosServ = regrasServ.map((r) => {
    const porNome = nomeRegraServico(r);
    if (porNome) return porNome;
    if (!usouTransacao && transacao + cartao > 0 && Math.abs(r.valor - (transacao + cartao)) <= 0.011) {
      usouTransacao = true;
      return "Taxa de transação";
    }
    if (!usouItem && porItemEsperado.some((e) => e > 0 && Math.abs(r.valor - e) <= 0.011)) {
      usouItem = true;
      return "Taxa por item vendido";
    }
    return "Taxa de serviço adicional";
  });
  const transacaoNaLista = rotulosServ.indexOf("Taxa de transação") >= 0;
  const transacaoDentro =
    transacao + cartao > 0 && temValor(o.net_service_fee) && (transacaoNaLista || (fecha(semTransacao) && !fecha(semTransacao + transacao + cartao)));
  if (regrasServ.length || regrasCom.length)
    console.log(
      "extrato Shopee regras",
      orderSn,
      JSON.stringify({
        servico: regrasServ.map((r, i) => [r.id, r.nome, r.categoria, rotulosServ[i], r.valor]),
        comissao: regrasCom.map((r) => [r.id, r.nome, r.valor]),
        promocoes: promocoesShopee(o.items),
      }),
    );

  // Partes de cada linha, como na Minha Renda: comissão bruta (e o ajuste) e as regras da taxa de serviço
  const porItem = (valor: number): { conta?: string } => {
    if (unidades < 1) return {};
    const unit = r2(valor / unidades);
    return Math.abs(unit * unidades - valor) < 0.005 ? { conta: `${brl(unit)} × ${unidades} ${unidades === 1 ? "item" : "itens"}` } : {};
  };
  // Valor da venda × %, como a Shopee explica a cobrança, quando o valor fecha com uma % de até 2 casas
  // (a Shopee arredonda item a item: tolerância de 1 centavo por unidade)
  const contaPct = (valor: number): { conta?: string } => {
    if (!(vendaTotal > 0) || !(valor > 0)) return {};
    for (const casas of [1, 2]) {
      const f = Math.pow(10, casas);
      const p = Math.round((valor / vendaTotal) * 100 * f) / f;
      if (p > 0 && Math.abs(r2((vendaTotal * p) / 100) - valor) <= 0.01 * Math.max(1, unidades))
        return { conta: `${brl(vendaTotal)} × ${p.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` };
    }
    return {};
  };
  const subCom: SubLinhaExtrato[] = [];
  if (comBruta > 0.004) subCom.push({ rotulo: "Taxa de comissão bruta", valor: r2(comBruta), ...contaPct(r2(comBruta)) });
  if (comAjuste > 0.004) subCom.push({ rotulo: "Ajuste por participação em ação comercial", valor: r2(comAjuste), menos: true });
  // Motivo da taxa de serviço adicional: o confirmado para a regra; sem ele, o que o extrato mostra (código da
  // regra e a promoção em que o item foi vendido), sem chutar o motivo
  const promocoes = promocoesShopee(o.items);
  const motivoAdicional = (r: RegraShopee): string => {
    const conhecido = r.id ? MOTIVOS_REGRA_SHOPEE[r.id] : undefined;
    if (conhecido) return conhecido;
    return [
      `A Shopee não informa o motivo no extrato${r.id ? ` (regra nº ${r.id})` : ""}.`,
      promocoes.length
        ? `Na venda, o item estava em: ${promocoes.join(", ")}.`
        : "Na venda, o item não estava em promoção: costuma ser campanha ou programa em que a loja entrou.",
    ].join(" ");
  };
  const subServ: SubLinhaExtrato[] = regrasServ.map((r, i) => {
    const rotulo = rotulosServ[i];
    const valor = r2(r.valor);
    if (rotulo === "Taxa por item vendido") return { rotulo, valor, ...porItem(valor) };
    return {
      rotulo,
      valor,
      ...contaPct(valor),
      ...(rotulo === "Taxa de serviço adicional" ? { detalhe: motivoAdicional(r) } : {}),
    };
  });
  if (regrasServ.length) {
    const resto = r2(servLiq - subServ.reduce((t, x) => t + x.valor, 0));
    if (resto > 0.02) subServ.push({ rotulo: "Outras taxas de serviço", valor: resto, ...contaPct(resto) });
  } else if (transacaoDentro) {
    subServ.push({ rotulo: "Taxa de transação", valor: r2(transacao + cartao), ...contaPct(r2(transacao + cartao)) });
    const resto = r2(servLiq - transacao - cartao);
    if (resto > 0.004) subServ.push({ rotulo: "Demais taxas de serviço", valor: resto });
  }

  const linhas: LinhaExtrato[] = [];
  if (comLiq > 0.004 || comBruta > 0.004)
    linhas.push({
      rotulo: "Taxa de comissão líquida",
      valor: r2(comLiq),
      tipo: "comissao",
      ...(regrasCom.length > 1 ? { detalhe: `regras: ${regrasCom.map((r) => `${r.nome || "comissão"} ${brl(r.valor)}`).join("; ")}` } : {}),
      ...(subCom.length ? { sub: subCom } : {}),
    });
  if (servLiq > 0.004 || servBruta > 0.004)
    linhas.push({
      rotulo: "Taxa de serviço líquida",
      valor: r2(servLiq),
      tipo: "servico",
      ...(servAjuste > 0.004 ? { detalhe: `já com o ajuste por participação em ação comercial de ${brl(servAjuste)} (bruta ${brl(servBruta)})` } : {}),
      ...(subServ.length ? { sub: subServ } : {}),
    });
  if (!transacaoDentro) {
    if (transacao > 0.004) linhas.push({ rotulo: "Taxa de transação", valor: r2(transacao), tipo: "servico", detalhe: "varia com o meio de pagamento (Pix, cartão à vista ou parcelado)" });
    if (cartao > 0.004) linhas.push({ rotulo: "Taxa de cartão de crédito", valor: r2(cartao), tipo: "servico" });
  }
  if (cupom > 0.004) linhas.push({ rotulo: "Cupom de desconto pago por você", valor: r2(cupom), tipo: "outro" });
  if (moedas > 0.004) linhas.push({ rotulo: "Cashback de moedas pago por você", valor: r2(moedas), tipo: "outro" });
  if (ams > 0.004) linhas.push({ rotulo: "Comissão de afiliados do vendedor", valor: r2(ams), tipo: "afiliado" });

  const conhecidos = [
    "commission_fee",
    "service_fee",
    "net_commission_fee",
    "net_service_fee",
    "seller_transaction_fee",
    "credit_card_transaction_fee",
    "voucher_from_seller",
    "seller_coin_cash_back",
    "ams_commission_fee",
    "order_ams_commission_fee",
  ].concat(INFO_SHOPEE.map((c) => c[0]));
  const extras: LinhaExtrato[] = [];
  INFO_SHOPEE.forEach(([campo, rotulo, detalhe]) => {
    const x = num(o[campo]);
    if (Math.abs(x) > 0.004) extras.push({ rotulo, valor: r2(Math.abs(x)), tipo: "outro", ...(detalhe ? { detalhe } : {}) });
  });
  Object.keys(o).forEach((k) => {
    if (conhecidos.indexOf(k) >= 0) return;
    if (!/(fee|commission|cash_back|tax)/i.test(k) || /(shipping|rebate|3pl|_pri$|^buyer_|^original_|^estimated|rate|percent)/i.test(k)) return;
    const x = num(o[k]);
    if (Math.abs(x) > 0.004) extras.push({ rotulo: EXTRAS_SHOPEE[k] ?? "Outro valor da Shopee", valor: r2(Math.abs(x)), tipo: "outro", ...(EXTRAS_SHOPEE[k] ? {} : { detalhe: `nome no extrato: ${k}` }) });
  });

  const total = soma(linhas);
  const extrato: Extrato = {
    mp: "shopee",
    situacao: "real",
    fonte:
      "Extrato do pedido na Shopee, com os mesmos nomes e o mesmo detalhamento da página Minha Renda. Desde 16/12/2025 a Shopee mostra a comissão e a taxa de serviço líquidas (depois do ajuste por ação comercial). Até o pedido ser concluído, ela ainda pode ajustar estes valores.",
    linhas,
    total,
    extras,
    resumo: { frete: r2(frete), ...(recebe !== null ? { repasse: r2(recebe) } : {}) },
    ...(recebe !== null && vendaTotal > 0 ? { conferencia: { rotulo: "Renda do pedido", recebe: r2(recebe), diferenca: r2(recebe - (vendaTotal - total - frete)) } } : {}),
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

// Valor da TikTok: número, texto ("-12.34") ou objeto com o valor dentro ({ amount: "12.34", currency: "BRL" })
function valorTT(v: unknown): number {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const x = Number(v.replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(x) ? x : 0;
  }
  if (typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    return valorTT(o.amount ?? o.value ?? o.val);
  }
  return 0;
}
// Registros que trazem o detalhe das taxas, no nível mais alto em que aparecem (o pedido ou cada lançamento), sem contar duas vezes
function registrosComDetalhe(v: unknown, nivel = 0): Record<string, unknown>[] {
  if (!v || typeof v !== "object" || nivel > 6) return [];
  if (Array.isArray(v)) return v.reduce((t: Record<string, unknown>[], x) => t.concat(registrosComDetalhe(x, nivel + 1)), []);
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => /breakdown/i.test(k) && /(fee|tax)/i.test(k))) return [o];
  return Object.keys(o).reduce((t: Record<string, unknown>[], k) => t.concat(registrosComDetalhe(o[k], nivel + 1)), []);
}
// Forma da resposta para o log do servidor (chaves, tipos e valores numéricos; nada de texto livre)
function forma(v: unknown, nivel = 0): unknown {
  if (nivel > 6) return "…";
  if (Array.isArray(v)) return v.slice(0, 3).map((x) => forma(x, nivel + 1));
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const r: Record<string, unknown> = {};
    Object.keys(o).forEach((k) => {
      if (/(name|address|phone|email|buyer|recipient)/i.test(k)) return;
      r[k] = forma(o[k], nivel + 1);
    });
    return r;
  }
  if (typeof v === "number") return v;
  if (typeof v === "string") return /^-?[0-9.]+$/.test(v) ? v : `texto(${v.length})`;
  return typeof v;
}

export async function extratoTikTok(storeId: string, shopId: string, orderId: string, vendidoEm: string | null): Promise<RespostaExtrato> {
  const acesso = await tokenTikTok(storeId, shopId);
  if (!acesso) return falha("sem_conexao", "A loja da TikTok Shop desta venda não está conectada. Reconecte em Integrações para ver o extrato.");
  type Reg = Record<string, unknown>;
  let resposta: unknown = null;
  let regs: Reg[] = [];
  let estimado = false;
  try {
    resposta = await ttsRequest<Reg>("GET", `/finance/202501/orders/${encodeURIComponent(orderId)}/statement_transactions`, acesso.token, { shopCipher: acesso.cipher });
    regs = registrosCom(resposta, "settlement_amount");
    // Pedido ainda não liquidado pode voltar com o extrato vazio (tudo zero): aí vale o estimado
    const folhasDetalhe: Folha[] = [];
    registrosComDetalhe(resposta).forEach((r) => Object.keys(r).forEach((k) => /breakdown/i.test(k) && folhas(r[k], [k], folhasDetalhe)));
    const temValor =
      regs.some((r) => ["revenue_amount", "settlement_amount", "fee_and_tax_amount", "fee_tax_amount"].some((c) => valorTT(r[c]) !== 0)) ||
      folhasDetalhe.some((f) => Math.abs(f.valor) > 0.004 && !/(rate|percent|ratio)/i.test(f.chave));
    if (!temValor) regs = [];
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
        resposta = regs;
        estimado = true;
      } catch (e) {
        console.error("extrato TikTok estimado", orderId, e);
        return falha("erro", "A TikTok Shop não devolveu o extrato agora. Tente de novo em instantes.");
      }
    }
  }
  if (!regs.length) return falha("sem_extrato", "A TikTok Shop ainda não mostra o extrato deste pedido.");

  // O detalhe das taxas pode estar no pedido ou em cada lançamento dele: usa o nível que tiver o detalhe
  const comDetalhe = registrosComDetalhe(resposta);
  const base: Reg[] = comDetalhe.length ? comDetalhe : regs;
  const campo = (r: Reg, nomes: string[]) => valorTT(r[nomes.find((c) => c in r) ?? nomes[0]]);
  const somaCampo = (lista: Reg[], nomes: string[]) => lista.reduce((a, r) => a + campo(r, nomes), 0);
  // Totais: do nível com detalhe; se lá vierem zerados, do resumo do pedido
  const totalDe = (nomes: string[]) => {
    const x = somaCampo(base, nomes);
    return x !== 0 ? x : somaCampo(regs, nomes);
  };
  const totalTaxas = totalDe(["fee_and_tax_amount", "fee_tax_amount", "est_fee_tax_amount", "est_fee_and_tax_amount"]);
  const todas: Folha[] = [];
  base.forEach((r) =>
    Object.keys(r).forEach((k) => {
      if (/breakdown/i.test(k) && /(fee|tax)/i.test(k)) folhas(r[k], [k], todas);
    })
  );
  // Campo genérico ("amount") dentro de um objeto com o nome da taxa: vale o nome do objeto
  todas.forEach((f) => {
    if (/^(amount|value|val)$/i.test(f.chave) && f.caminho.length) f.chave = f.caminho[f.caminho.length - 1];
  });
  const uteis = todas.filter((f) => !IGNORAR_TT.test(f.chave) && !TOTAL_TT.test(f.chave) && !/(breakdown|^fee$|^tax$|currency)/i.test(f.chave) && Math.abs(f.valor) > 0.004);
  // Sinal: a TikTok manda as taxas negativas (ou positivas, conforme a versão); o total diz qual é a convenção
  const negativas = totalTaxas !== 0 ? totalTaxas < 0 : uteis.filter((f) => f.valor < 0).length >= uteis.filter((f) => f.valor > 0).length;
  const porChave = new Map<string, LinhaExtrato>();
  uteis.forEach((f) => {
    const nome = f.chave.replace(/^est_/, "").replace(/_amount$/, "");
    const chave = `${tipoTT(f.chave, f.caminho)}:${nome}`;
    const valor = negativas ? -f.valor : f.valor;
    const atual = porChave.get(chave);
    if (atual) atual.valor = r2(atual.valor + valor);
    else
      porChave.set(chave, {
        rotulo: ROTULOS_TT[nome] ?? (tipoTT(f.chave, f.caminho) === "imposto" ? "Imposto" : "Outra taxa da TikTok"),
        valor: r2(valor),
        tipo: tipoTT(f.chave, f.caminho),
        ...(ROTULOS_TT[nome] ? {} : { detalhe: `nome no extrato: ${f.chave}` }),
      });
  });
  let linhas = Array.from(porChave.values()).filter((l) => Math.abs(l.valor) > 0.004);
  if (!linhas.length && totalTaxas !== 0) linhas = [{ rotulo: "Taxas e impostos", valor: r2(Math.abs(totalTaxas)), tipo: "servico", detalhe: "a TikTok mandou só o total" }];
  const receita = totalDe(["revenue_amount", "est_revenue_amount"]);
  const frete = Math.abs(totalDe(["shipping_cost_amount", "est_shipping_cost_amount"]));
  const repasse = totalDe(["settlement_amount", "est_settlement_amount"]);
  // Nada lido: guarda a forma da resposta no log do servidor para ajustar a leitura
  if (!linhas.length && repasse === 0) console.error("extrato TikTok sem valores", orderId, JSON.stringify(forma(resposta)).slice(0, 6000));
  if (!linhas.length && repasse === 0 && receita === 0)
    return falha("sem_extrato", "A TikTok Shop devolveu o extrato deste pedido sem valores. Se o pedido foi cancelado ou reembolsado, as taxas foram devolvidas.");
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
