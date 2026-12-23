// Peso e medidas do produto para o frete do Mercado Livre.
// Peso cúbico (kg) = comprimento x largura x altura (cm) / 6000. O Mercado Livre cobra o envio pelo maior
// entre o peso real e o cúbico (pesoFaturavelKg); a calculadora passa esse peso para custoEnvioMl.
export const DIVISOR_CUBICO = 6000;

export type Medidas = { pesoKg: number; comprimentoCm: number; larguraCm: number; alturaCm: number };

export function pesoCubicoKg(m: Pick<Medidas, "comprimentoCm" | "larguraCm" | "alturaCm">): number {
  const v = m.comprimentoCm * m.larguraCm * m.alturaCm;
  return v > 0 ? v / DIVISOR_CUBICO : 0;
}

export function pesoFaturavelKg(m: Medidas): number {
  return Math.max(m.pesoKg, pesoCubicoKg(m));
}

export function medidasDoProduto(p: {
  peso_kg?: number | null;
  comprimento_cm?: number | null;
  largura_cm?: number | null;
  altura_cm?: number | null;
}): Medidas {
  return {
    pesoKg: Number(p.peso_kg ?? 0),
    comprimentoCm: Number(p.comprimento_cm ?? 0),
    larguraCm: Number(p.largura_cm ?? 0),
    alturaCm: Number(p.altura_cm ?? 0),
  };
}

// ---------- Custo de envio do Mercado Livre para o vendedor ----------
// Fonte: https://www.mercadolivre.com.br/ajuda/40538 (consultada em 23/12/2026).
// Vale para MercadoLíder, reputação verde ou sem reputação, produto novo, por Full, Coleta ou Agências, em todo o Brasil;
// o desconto da reputação verde (até 50%) já está nos valores. Não vale para Full Super, livros, categorias especiais,
// alimento para animais, usado ou anúncio grátis e atacado. Kit paga um envio só (peso do kit embalado).
// O peso é o maior entre o real e o cúbico (o Mercado Livre considera sempre o maior). A página não diz em qual
// faixa entra um peso exatamente no limite.

/** Limite de cada faixa de preço do produto (R$): até 18,99; 19 a 48,99; 49 a 78,99; 79 a 99,99; ...; 200 ou mais. */
export const FAIXAS_PRECO_ENVIO_ML = [18.99, 48.99, 78.99, 99.99, 119.99, 149.99, 199.99, Infinity];
const ROTULO_PRECO_ENVIO = ["preço até R$ 18,99", "preço de R$ 19 a 48,99", "preço de R$ 49 a 78,99", "preço de R$ 79 a 99,99", "preço de R$ 100 a 119,99", "preço de R$ 120 a 149,99", "preço de R$ 150 a 199,99", "preço de R$ 200 ou mais"];

/** Custo em R$ por faixa de peso (linhas) e de preço (colunas, na ordem de FAIXAS_PRECO_ENVIO_ML). */
export const TABELA_ENVIO_ML: { ate: number; rotulo: string; v: number[] }[] = [
  { ate: 0.3, rotulo: "até 0,3 kg", v: [5.65, 6.85, 8.15, 12.95, 14.95, 16.95, 19.05, 21.65] },
  { ate: 0.5, rotulo: "de 0,3 a 0,5 kg", v: [5.95, 6.95, 8.25, 13.85, 16.15, 18.15, 20.45, 23.25] },
  { ate: 1, rotulo: "de 0,5 a 1 kg", v: [6.05, 7.15, 8.45, 14.45, 16.85, 19.05, 21.35, 24.45] },
  { ate: 1.5, rotulo: "de 1 a 1,5 kg", v: [6.15, 7.35, 8.65, 14.75, 17.15, 19.45, 21.75, 25.45] },
  { ate: 2, rotulo: "de 1,5 a 2 kg", v: [6.25, 7.45, 8.75, 15.05, 17.65, 19.85, 22.25, 25.55] },
  { ate: 3, rotulo: "de 2 a 3 kg", v: [6.35, 8.65, 9.15, 16.45, 19.15, 21.65, 24.35, 27.05] },
  { ate: 4, rotulo: "de 3 a 4 kg", v: [6.45, 8.75, 9.75, 17.85, 20.75, 23.35, 26.35, 29.25] },
  { ate: 5, rotulo: "de 4 a 5 kg", v: [6.55, 8.85, 10.25, 19.75, 22.85, 26.05, 29.25, 32.45] },
  { ate: 6, rotulo: "de 5 a 6 kg", v: [6.65, 8.95, 10.35, 25.95, 29.15, 33.35, 36.45, 40.85] },
  { ate: 7, rotulo: "de 6 a 7 kg", v: [6.75, 9.05, 10.45, 27.55, 31.65, 36.75, 40.85, 45.25] },
  { ate: 8, rotulo: "de 7 a 8 kg", v: [6.85, 9.25, 10.55, 29.45, 34.35, 39.25, 44.15, 49.35] },
  { ate: 9, rotulo: "de 8 a 9 kg", v: [6.95, 9.35, 10.65, 30.25, 35.25, 40.35, 45.35, 50.75] },
  { ate: 10, rotulo: "de 9 a 10 kg", v: [7.05, 9.45, 10.85, 38.25, 45.05, 51.95, 58.75, 65.85] },
  { ate: 11, rotulo: "de 10 a 11 kg", v: [7.05, 9.65, 11.05, 41.65, 48.55, 55.45, 62.35, 69.35] },
  { ate: 13, rotulo: "de 11 a 13 kg", v: [7.15, 10.05, 11.45, 42.55, 49.75, 56.85, 63.85, 70.95] },
  { ate: 15, rotulo: "de 13 a 15 kg", v: [7.25, 10.25, 11.65, 45.55, 52.95, 60.55, 68.15, 75.65] },
  { ate: 17, rotulo: "de 15 a 17 kg", v: [7.35, 10.45, 11.85, 48.95, 56.55, 64.05, 71.35, 79.35] },
  { ate: 20, rotulo: "de 17 a 20 kg", v: [7.45, 10.65, 12.05, 55.15, 64.35, 73.55, 82.75, 91.95] },
  { ate: 25, rotulo: "de 20 a 25 kg", v: [7.65, 11.05, 12.25, 64.55, 75.75, 85.45, 96.25, 106.85] },
  { ate: 30, rotulo: "de 25 a 30 kg", v: [7.75, 11.25, 12.45, 66.45, 76.05, 86.25, 97.15, 107.85] },
  { ate: 40, rotulo: "de 30 a 40 kg", v: [7.85, 11.45, 12.65, 68.35, 79.65, 89.75, 100.05, 107.95] },
  { ate: 50, rotulo: "de 40 a 50 kg", v: [7.95, 11.65, 12.85, 70.95, 81.85, 92.85, 103.45, 111.65] },
  { ate: 60, rotulo: "de 50 a 60 kg", v: [8.05, 11.85, 13.05, 75.55, 87.25, 99.05, 110.25, 119.05] },
  { ate: 70, rotulo: "de 60 a 70 kg", v: [8.15, 12.05, 13.25, 80.95, 93.75, 105.95, 118.05, 127.45] },
  { ate: 80, rotulo: "de 70 a 80 kg", v: [8.25, 12.25, 13.45, 84.65, 97.95, 110.75, 123.35, 133.15] },
  { ate: 90, rotulo: "de 80 a 90 kg", v: [8.35, 12.45, 13.65, 94.05, 108.35, 122.95, 136.95, 147.85] },
  { ate: 100, rotulo: "de 90 a 100 kg", v: [8.45, 12.65, 13.85, 107.45, 124.85, 140.45, 156.45, 168.85] },
  { ate: 125, rotulo: "de 100 a 125 kg", v: [8.55, 12.85, 14.05, 120.15, 138.95, 156.95, 174.85, 188.85] },
  { ate: 150, rotulo: "de 125 a 150 kg", v: [8.65, 12.85, 14.25, 127.45, 147.05, 166.55, 185.55, 200.35] },
  { ate: Infinity, rotulo: "acima de 150 kg", v: [8.75, 12.85, 14.45, 167.05, 193.35, 218.45, 243.45, 262.85] },
];

export type CustoEnvioMl = {
  valor: number;
  /** Valor da tabela antes do limite de metade do preço. */
  tabela: number;
  faixaPeso: string;
  faixaPreco: string;
  /** metade: abaixo de R$ 19 vale metade do preço (menor que a tabela); rapido: frete grátis rápido opcional abaixo de R$ 79. */
  regra: "tabela" | "metade" | "rapido";
  /** Peso exatamente no limite entre duas faixas: a página não diz em qual entra; aqui vale a de baixo. */
  noLimite: { faixa: string; valor: number } | null;
};

function calcularEnvio(preco: number, iPeso: number, rapido: boolean) {
  const linha = TABELA_ENVIO_ML[iPeso];
  const iPreco = FAIXAS_PRECO_ENVIO_ML.findIndex((a) => preco <= a + 1e-9);
  const rapidoVale = rapido && iPreco <= 2;
  const tabela = linha.v[rapidoVale ? 3 : iPreco];
  const metade = !rapidoVale && iPreco === 0 && preco / 2 < tabela;
  return { linha, iPreco, rapidoVale, tabela, metade, valor: Math.round((metade ? preco / 2 : tabela) * 100) / 100 };
}

/** Custo de envio do Mercado Livre pago pelo vendedor, pelo preço do produto e pelo peso considerado (o maior entre o real e o cúbico). */
export function custoEnvioMl(preco: number, pesoKg: number, rapido = false): CustoEnvioMl | null {
  if (!(preco > 0) || !(pesoKg > 0)) return null;
  const iPeso = TABELA_ENVIO_ML.findIndex((f) => pesoKg <= f.ate + 1e-9);
  const c = calcularEnvio(preco, iPeso, rapido);
  const limite = iPeso < TABELA_ENVIO_ML.length - 1 && Math.abs(pesoKg - c.linha.ate) < 1e-9;
  const deCima = limite ? calcularEnvio(preco, iPeso + 1, rapido) : null;
  return {
    valor: c.valor,
    tabela: c.tabela,
    faixaPeso: c.linha.rotulo,
    faixaPreco: c.rapidoVale ? "frete grátis rápido" : ROTULO_PRECO_ENVIO[c.iPreco],
    regra: c.rapidoVale ? "rapido" : c.metade ? "metade" : "tabela",
    noLimite: deCima && deCima.valor !== c.valor ? { faixa: deCima.linha.rotulo, valor: deCima.valor } : null,
  };
}

/** Preços em que o custo de envio muda (para achar o preço mínimo faixa por faixa): limites da tabela e,
 *  abaixo de R$ 19, onde metade do preço passa a ser maior que a tabela. */
export function limitesEnvioMl(pesoKg: number): number[] {
  const lim = FAIXAS_PRECO_ENVIO_ML.slice();
  if (pesoKg > 0) {
    const linha = TABELA_ENVIO_ML[TABELA_ENVIO_ML.findIndex((f) => pesoKg <= f.ate + 1e-9)];
    const corte = linha.v[0] * 2;
    if (corte < FAIXAS_PRECO_ENVIO_ML[0]) lim.push(corte);
  }
  return lim.sort((a, b) => a - b);
}
