// Conta de um canal da calculadora (TikTok Shop, Shopee, Mercado Livre): comissão e tarifa pela faixa do preço,
// custo de envio do Mercado Livre, afiliado, publicidade, imposto e o menor preço para a margem ou para a sobra desejada.
// Função pura (sem React, sem banco): a mesma conta serve a calculadora de cada canal e a aba "Todos de uma vez".
import { calcularLucro, precoParaMargem, type EntradaPreco, type Resultado } from "@/lib/pricing";
import { CANAIS, type Canal, type CanalId } from "@/lib/taxas-publicas";
import { custoEnvioMl, limitesEnvioMl } from "@/lib/frete-ml";

// O que muda de um canal para outro: onde a margem/preço são salvos no produto e quais campos aparecem.
export const CFG_CANAL: Record<
  CanalId,
  {
    margemKey: string;
    precoKey: string;
    configKey: string;
    freteGratis: boolean;
    fretePago: boolean;
    comissaoEditavel: boolean;
    cpf: boolean;
    rotuloTarifa: string;
    afiliadoSeparado: boolean;
    adsSempreAberto: boolean;
  }
> = {
  tiktok_shop: { margemKey: "tiktok_margem", precoKey: "tiktok_preco", configKey: "tiktok_config", freteGratis: true, fretePago: false, comissaoEditavel: false, cpf: false, rotuloTarifa: "Tarifa por item", afiliadoSeparado: false, adsSempreAberto: false },
  shopee: { margemKey: "shopee_margem", precoKey: "shopee_preco", configKey: "shopee_config", freteGratis: false, fretePago: false, comissaoEditavel: false, cpf: true, rotuloTarifa: "Taxa fixa por item", afiliadoSeparado: true, adsSempreAberto: true },
  mercado_livre: { margemKey: "promo_min_margin", precoKey: "ml_preco", configKey: "ml_config", freteGratis: false, fretePago: true, comissaoEditavel: true, cpf: false, rotuloTarifa: "Taxa fixa por item", afiliadoSeparado: true, adsSempreAberto: false },
};

export type ParametrosConta = {
  custo: number; // custo do produto (R$)
  imposto: number; // imposto sobre o preço de venda (%), como no Simples
  extra: number; // custo extra por venda (R$)
  comissao: number | null; // comissão digitada (só onde é editável); null = a da faixa
  cpf: boolean; // Shopee: vendedor CPF paga R$ 3 a mais por item
  freteGratisPct: number; // TikTok Shop: programa de frete grátis (%)
  afiliadoPct: number;
  adsPct: number; // publicidade (ACOS, %); 0 = sem publicidade
  freteManual: boolean; // Mercado Livre: valor digitado em vez da tabela de envio
  freteDigitado: number;
  freteRapido: boolean;
  pesoContaKg: number; // maior entre o peso real e o cúbico; 0 = sem peso (o envio do ML não é calculado)
};

export type ContaCanal = {
  canal: Canal;
  taxas: (p: number) => { com: number; fixa: number; metade: boolean };
  envio: (p: number) => { valor: number; metade: boolean } | null;
  entrada: (p: number) => EntradaPreco;
  envioPelaTabela: boolean;
  limites: number[];
  resultado: (p: number) => Resultado;
  precoMinimo: (margem: number) => number | null;
  precoParaSobra: (sobra: number) => number | null;
};

export function contaCanal(id: CanalId, q: ParametrosConta): ContaCanal {
  const CAN = CANAIS.find((c) => c.id === id)!;
  const cfg = CFG_CANAL[id];
  // Imposto simples: % sobre o preço de venda
  const empresa: EntradaPreco["empresa"] = { regime: "simples", simples_aliquota: q.imposto, icms_pct: 0, pis_pct: 0, cofins_pct: 0, irpj_csll_pct: 0 };

  // Comissão e tarifa da faixa do preço (a tabela de cada canal está em taxas-publicas).
  // "metade" (Mercado Livre abaixo de R$ 12,50): a taxa fixa é metade do preço, tratada como +50% de comissão.
  function taxas(p: number) {
    const f = CAN.faixas.find((x) => p <= x.ate) ?? CAN.faixas[CAN.faixas.length - 1];
    const metade = f.fixa === "metade";
    const com = cfg.comissaoEditavel && q.comissao != null ? q.comissao : f.comissao;
    const fixa = (typeof f.fixa === "number" ? f.fixa : 0) + (cfg.cpf && q.cpf ? 3 : 0);
    return { com, fixa, metade };
  }

  // Custo de envio do Mercado Livre no preço p: pela tabela ou o valor digitado. Sem o peso, não calcula.
  const envioPelaTabela = cfg.fretePago && !q.freteManual;
  function envio(p: number): { valor: number; metade: boolean } | null {
    if (!cfg.fretePago) return null;
    if (q.freteManual) return { valor: q.freteDigitado, metade: false };
    const c = custoEnvioMl(p, q.pesoContaKg, q.freteRapido);
    return c ? { valor: c.valor, metade: c.regra === "metade" } : null;
  }

  function entrada(p: number): EntradaPreco {
    const t = taxas(p);
    const env = envio(p);
    // Abaixo de R$ 19 o envio pode ser metade do preço: entra como +50% para o preço mínimo sair certo.
    const envMetade = env?.metade === true;
    return {
      custo: q.custo,
      credito: 0,
      feePct: t.com + (t.metade ? 50 : 0) + (envMetade ? 50 : 0) + q.afiliadoPct + (cfg.freteGratis ? q.freteGratisPct : 0) + q.adsPct,
      feeFixo: t.fixa,
      frete: q.extra + (env && !envMetade ? env.valor : 0),
      empresa,
    };
  }

  // Onde a conta muda: faixas de comissão do canal e, no Mercado Livre, as do custo de envio pelo preço.
  const limites = Array.from(new Set(CAN.faixas.map((f) => f.ate).concat(envioPelaTabela ? limitesEnvioMl(q.pesoContaKg) : []))).sort((a, b) => a - b);

  // Menor preço que entrega a margem, faixa por faixa.
  function precoMinimo(m: number): number | null {
    let inicio = 0;
    for (const ate of limites) {
      const ent = entrada(Math.min(ate, inicio + 0.01));
      const p = precoParaMargem(m, ent);
      if (p != null && p <= ate) {
        if (p > inicio) return p;
        const piso = inicio + 0.01;
        if (calcularLucro(piso, entrada(piso)).margem >= m) return piso;
      }
      inicio = ate;
    }
    return null;
  }

  // Menor preço que deixa "v" reais de sobra por venda, faixa por faixa.
  function precoParaSobra(v: number): number | null {
    let inicio = 0;
    for (const ate of limites) {
      const ent = entrada(Math.min(ate, inicio + 0.01));
      const denom = 1 - (ent.feePct + q.imposto) / 100;
      if (denom > 0) {
        const p = (v + q.custo + ent.frete + ent.feeFixo) / denom;
        if (p <= ate) {
          if (p > inicio) return p;
          const piso = inicio + 0.01;
          if (calcularLucro(piso, entrada(piso)).lucro >= v) return piso;
        }
      }
      inicio = ate;
    }
    return null;
  }

  return { canal: CAN, taxas, envio, entrada, envioPelaTabela, limites, resultado: (p) => calcularLucro(p, entrada(p)), precoMinimo, precoParaSobra };
}
