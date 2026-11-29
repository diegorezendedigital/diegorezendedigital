// Regras de filtro da tela de Pedidos. São funções puras: a lista e a faixa por marketplace usam as mesmas.

export type FiltroCusto = "todos" | "com" | "sem" | "negativos";

type VendaMin = { pedido: string; pack: string; produto: string; sku: string; uf: string; mp: string; preco: number; custo: number; sobra: number };

// Um pedido com vários itens é identificado pelo pacote (pack) ou, se não houver, pelo número do pedido
export const chavePedido = (l: { pack: string; pedido: string }) => l.pack || l.pedido;

// Busca digitada na tela (a pesquisa em todas as datas já vem do banco; aqui só afina a lista)
export function passaBusca(l: VendaMin, q: string): boolean {
  return !q || l.pedido.toLowerCase().includes(q) || l.pack.includes(q) || l.produto.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q) || l.uf.toLowerCase() === q;
}

// Filtro de custo. O pedido conta inteiro: "sem custo" = algum item sem custo; "negativos" = soma do pedido abaixo de zero.
export function filtrarPorCusto<T extends VendaMin>(base: T[], filtro: FiltroCusto): T[] {
  if (filtro === "todos") return base;
  if (filtro === "negativos") {
    const somaPedido = new Map<string, number>();
    base.forEach((l) => somaPedido.set(chavePedido(l), (somaPedido.get(chavePedido(l)) ?? 0) + l.sobra));
    return base.filter((l) => (somaPedido.get(chavePedido(l)) ?? 0) < -0.004);
  }
  const semCusto = new Set(base.filter((l) => l.custo === 0).map(chavePedido));
  return base.filter((l) => semCusto.has(chavePedido(l)) === (filtro === "sem"));
}

export const MARKETPLACES = [
  { id: "mercado_livre", nome: "Mercado Livre" },
  { id: "shopee", nome: "Shopee" },
  { id: "tiktok_shop", nome: "TikTok Shop" },
] as const;

// margem = lucro ÷ faturamento, em % (a mesma "margem de contribuição" da tela); null quando não há venda.
export type TotalMarketplace = { id: string; nome: string; pedidos: number; faturamento: number; lucro: number; margem: number | null };

// Faturamento, lucro (o "sobrou") e margem de cada marketplace, já com o filtro de custo aplicado dentro de cada um:
// é exatamente o que a lista mostra ao clicar nele. Pedido com vários itens conta uma vez.
export function totaisPorMarketplace(vendas: VendaMin[], filtro: FiltroCusto = "todos"): TotalMarketplace[] {
  return MARKETPLACES.map((m) => {
    const doMp = filtrarPorCusto(vendas.filter((l) => l.mp === m.id), filtro);
    const faturamento = doMp.reduce((t, l) => t + l.preco, 0);
    const lucro = doMp.reduce((t, l) => t + l.sobra, 0);
    return {
      id: m.id,
      nome: m.nome,
      pedidos: new Set(doMp.map(chavePedido)).size,
      faturamento,
      lucro,
      margem: faturamento > 0 ? (lucro / faturamento) * 100 : null,
    };
  });
}
