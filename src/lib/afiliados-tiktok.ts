// Contas da aba "Afiliados TikTok": agrupa as vendas de afiliado da TikTok Shop por pedido, criador e produto.
// Funções puras (sem tela e sem banco): a página só chama e mostra o resultado.

import { lerCriador } from "@/lib/criador";

// Uma linha da tabela de vendas (um produto de um pedido), só com o que esta aba usa
export type VendaTT = {
  id: string;
  data: string; // ISO
  pedido: string; // número do pedido na TikTok
  produto: string;
  sku: string;
  qtd: number;
  contaId: string; // loja (shop_id)
  preco: number; // valor da venda
  comissao: number; // taxas totais cobradas pela TikTok (já inclui o afiliado)
  afiliado: number; // parte da comissão paga ao criador
  origem: string; // live | video | vitrine | anuncio | afiliado | amostra | ""
  criador: string; // texto guardado na venda ("@a", "~@a|@b")
  custo: number;
  sobra: number; // o que sobrou depois de tudo (já desconta a comissão do afiliado)
};

type VendaBanco = {
  id: string;
  sold_at: string;
  order_number?: string | null;
  external_id?: string | null;
  title?: string | null;
  sku?: string | null;
  quantity?: number | null;
  ml_user_id?: string | null;
  sale_price?: number | null;
  fees_total?: number | null;
  affiliate_fee?: number | null;
  sale_origin?: string | null;
  affiliate_handle?: string | null;
  cost_price?: number | null;
  profit?: number | null;
};

export function vendaTT(s: VendaBanco): VendaTT {
  return {
    id: s.id,
    data: s.sold_at,
    pedido: s.order_number || (s.external_id ?? "").split(":")[0] || s.id,
    produto: s.title || "—",
    sku: s.sku || "",
    qtd: Math.max(Number(s.quantity) || 1, 1),
    contaId: s.ml_user_id || "",
    preco: Number(s.sale_price) || 0,
    comissao: Number(s.fees_total) || 0,
    afiliado: Number(s.affiliate_fee) || 0,
    origem: s.sale_origin || "",
    criador: s.affiliate_handle || "",
    custo: Number(s.cost_price) || 0,
    sobra: Number(s.profit) || 0,
  };
}

// ---------- o que é venda de afiliado ----------

// Amostra: pedido que o vendedor manda para um criador (venda R$ 0, só o custo da peça). Não é venda de afiliado.
export const ehAmostra = (v: VendaTT) => v.origem === "amostra";
// Venda de afiliado: pagou comissão ao criador, já tem criador identificado ou está marcada como afiliado
export const ehAfiliado = (v: VendaTT) => !ehAmostra(v) && (v.afiliado > 0 || !!lerCriador(v.criador) || v.origem === "afiliado");

export type FiltroOrigem = "todas" | "live" | "video" | "vitrine" | "anuncio" | "afiliado";
export const ORIGENS: { id: FiltroOrigem; nome: string }[] = [
  { id: "todas", nome: "Todas" },
  { id: "live", nome: "LIVE" },
  { id: "video", nome: "Vídeo" },
  { id: "vitrine", nome: "Vitrine" },
  { id: "anuncio", nome: "Anúncio" },
  { id: "afiliado", nome: "Não identificada" },
];
export const NOME_ORIGEM: Record<string, string> = { live: "LIVE", video: "Vídeo", vitrine: "Vitrine", anuncio: "Anúncio", afiliado: "Afiliado", amostra: "Amostra" };

// Origem da venda de afiliado; sem informação da TikTok = "afiliado"
const origemDe = (v: VendaTT) => (v.origem && v.origem !== "amostra" ? v.origem : "afiliado");

// Vendas da loja escolhida (vazio = todas as lojas) que passam no filtro de origem
export function filtrarAfiliados(vendas: VendaTT[], loja: string, origem: FiltroOrigem): VendaTT[] {
  return vendas.filter((v) => (!loja || v.contaId === loja) && ehAfiliado(v) && (origem === "todas" || origemDe(v) === origem));
}

// ---------- pedidos ----------

export type PedidoAfil = {
  pedido: string;
  data: string;
  contaId: string;
  itens: { produto: string; sku: string; qtd: number }[];
  qtd: number;
  preco: number;
  comissao: number;
  afiliado: number;
  custo: number;
  sobra: number;
  margem: number; // sobre o valor da venda, em %
  origem: string;
  criador: string; // texto guardado ("" = não identificado)
};

const arred = (n: number) => Math.round(n * 100) / 100;

// Um pedido com vários produtos vira uma linha só (valores somados). Mais recentes primeiro.
export function agruparPedidos(vendas: VendaTT[]): PedidoAfil[] {
  const mapa = new Map<string, VendaTT[]>();
  for (const v of vendas) mapa.set(v.pedido, [...(mapa.get(v.pedido) ?? []), v]);
  const lista: PedidoAfil[] = [];
  for (const [pedido, itens] of mapa) {
    const preco = arred(itens.reduce((t, x) => t + x.preco, 0));
    const sobra = arred(itens.reduce((t, x) => t + x.sobra, 0));
    // Se os itens divergem (não deveria), vale o criador certo antes do provável
    const criadores = itens.map((x) => x.criador).filter((c) => !!lerCriador(c));
    const criador = criadores.find((c) => !lerCriador(c)?.provavel) ?? criadores[0] ?? "";
    lista.push({
      pedido,
      data: itens.map((x) => x.data).sort()[0],
      contaId: itens[0].contaId,
      itens: itens.map((x) => ({ produto: x.produto, sku: x.sku, qtd: x.qtd })),
      qtd: itens.reduce((t, x) => t + x.qtd, 0),
      preco,
      comissao: arred(itens.reduce((t, x) => t + x.comissao, 0)),
      afiliado: arred(itens.reduce((t, x) => t + x.afiliado, 0)),
      custo: arred(itens.reduce((t, x) => t + x.custo, 0)),
      sobra,
      margem: preco > 0 ? (sobra / preco) * 100 : 0,
      origem: ehAmostra(itens[0]) ? "amostra" : itens.map(origemDe).find((o) => o !== "afiliado") ?? origemDe(itens[0]),
      criador,
    });
  }
  return lista.sort((a, b) => b.data.localeCompare(a.data));
}

// ---------- resumo ----------

export type Resumo = {
  pedidos: number;
  venda: number;
  afiliado: number; // comissão paga aos criadores
  sobra: number;
  pctComissao: number; // comissão ÷ venda, em %
  margem: number; // sobra ÷ venda, em %
  pctDaLoja: number | null; // venda de afiliado ÷ venda total da loja no período, em %
  criadores: number; // criadores diferentes (só os identificados com certeza)
  semCriador: number; // pedidos sem @ certo (inclui os que só têm palpite)
  provaveis: number; // desses, os que têm um palpite "provável"
  negativos: number; // pedidos que deram prejuízo
};

export function resumir(pedidos: PedidoAfil[], vendaTotalDaLoja: number): Resumo {
  const venda = pedidos.reduce((t, p) => t + p.preco, 0);
  const afiliado = pedidos.reduce((t, p) => t + p.afiliado, 0);
  const sobra = pedidos.reduce((t, p) => t + p.sobra, 0);
  const nomes = new Set<string>();
  let semCriador = 0;
  let provaveis = 0;
  for (const p of pedidos) {
    const c = lerCriador(p.criador);
    // Palpite "provável" não vale como criador: o pedido continua sem @ (só mostra o palpite)
    if (!c || c.provavel) {
      semCriador++;
      if (c) provaveis++;
    } else nomes.add(c.principal.toLowerCase());
  }
  return {
    pedidos: pedidos.length,
    venda,
    afiliado,
    sobra,
    pctComissao: venda > 0 ? (afiliado / venda) * 100 : 0,
    margem: venda > 0 ? (sobra / venda) * 100 : 0,
    pctDaLoja: vendaTotalDaLoja > 0 ? (venda / vendaTotalDaLoja) * 100 : null,
    criadores: nomes.size,
    semCriador,
    provaveis,
    negativos: pedidos.filter((p) => p.sobra < -0.004).length,
  };
}

export type ResumoAmostras = { pedidos: number; unidades: number; custo: number };
export function resumirAmostras(vendas: VendaTT[]): ResumoAmostras {
  return { pedidos: new Set(vendas.map((v) => v.pedido)).size, unidades: vendas.reduce((t, v) => t + v.qtd, 0), custo: vendas.reduce((t, v) => t + v.custo, 0) };
}

// ---------- ranking de criadores ----------

export type Criador = {
  chave: string; // @ em minúsculas ("" = sem @)
  nome: string; // "@fulano" ou "Sem @ identificado"
  semArroba: boolean;
  pedidos: PedidoAfil[];
  venda: number;
  afiliado: number;
  sobra: number;
  margem: number;
  provaveis: number; // pedidos sem @ certo que têm um palpite "provável"
  origens: Record<string, number>; // pedidos por origem
};

export type ChaveOrdem = "venda" | "pedidos" | "afiliado" | "sobra" | "margem";
export const NOME_ORDEM: Record<ChaveOrdem, string> = { venda: "Vendas", pedidos: "Pedidos", afiliado: "Comissão", sobra: "Sobrou", margem: "Margem" };

const valorOrdem = (x: { venda: number; pedidos: number; afiliado: number; sobra: number; margem: number }, k: ChaveOrdem) => x[k];

export function rankingCriadores(pedidos: PedidoAfil[], ordem: ChaveOrdem = "venda"): Criador[] {
  const mapa = new Map<string, Criador>();
  for (const p of pedidos) {
    const palpite = lerCriador(p.criador);
    // Só o @ certo leva o pedido para um criador. O "provável" (a TikTok não disse qual dos criadores fechou) fica em "Sem @ identificado"
    // com o palpite na linha do pedido: creditar o palpite ao 1º candidato inflaria as vendas de quem talvez nem vendeu.
    const c = palpite && !palpite.provavel ? palpite : null;
    const chave = c ? c.principal.toLowerCase() : "";
    const r = mapa.get(chave) ?? { chave, nome: c ? `@${c.principal}` : "Sem @ identificado", semArroba: !c, pedidos: [], venda: 0, afiliado: 0, sobra: 0, margem: 0, provaveis: 0, origens: {} };
    r.pedidos.push(p);
    r.venda += p.preco;
    r.afiliado += p.afiliado;
    r.sobra += p.sobra;
    if (palpite?.provavel) r.provaveis++;
    r.origens[p.origem] = (r.origens[p.origem] ?? 0) + 1;
    mapa.set(chave, r);
  }
  const lista = [...mapa.values()].map((r) => ({ ...r, margem: r.venda > 0 ? (r.sobra / r.venda) * 100 : 0 }));
  // Quem não tem @ fica sempre por último; os criadores seguem a ordem escolhida
  return lista.sort((a, b) => Number(a.semArroba) - Number(b.semArroba) || valorOrdem({ ...b, pedidos: b.pedidos.length }, ordem) - valorOrdem({ ...a, pedidos: a.pedidos.length }, ordem));
}

// ---------- ranking de produtos ----------

export type ProdutoAfil = {
  chave: string;
  produto: string;
  sku: string;
  qtd: number;
  pedidos: number;
  venda: number;
  afiliado: number;
  sobra: number;
  margem: number;
  criadores: { nome: string; semArroba: boolean; qtd: number; venda: number }[]; // quem mais vendeu este produto
};

export function rankingProdutos(vendas: VendaTT[], ordem: ChaveOrdem = "venda"): ProdutoAfil[] {
  // O @ é do pedido: todos os produtos do pedido saem para o mesmo criador (só vale o @ certo, não o palpite "provável")
  const criadorDoPedido = new Map<string, string>();
  for (const v of vendas) {
    const c = lerCriador(v.criador);
    if (c && !c.provavel && !criadorDoPedido.has(v.pedido)) criadorDoPedido.set(v.pedido, v.criador);
  }
  const mapa = new Map<string, { p: ProdutoAfil; pedidos: Set<string>; cri: Map<string, { nome: string; semArroba: boolean; qtd: number; venda: number }> }>();
  for (const v of vendas) {
    const chave = (v.sku || v.produto).toLowerCase();
    const e = mapa.get(chave) ?? { p: { chave, produto: v.produto, sku: v.sku, qtd: 0, pedidos: 0, venda: 0, afiliado: 0, sobra: 0, margem: 0, criadores: [] }, pedidos: new Set<string>(), cri: new Map() };
    if (e.p.produto === "—" && v.produto !== "—") e.p.produto = v.produto;
    e.p.qtd += v.qtd;
    e.p.venda += v.preco;
    e.p.afiliado += v.afiliado;
    e.p.sobra += v.sobra;
    e.pedidos.add(v.pedido);
    const c = lerCriador(criadorDoPedido.get(v.pedido));
    const ck = c ? c.principal.toLowerCase() : "";
    const ec = e.cri.get(ck) ?? { nome: c ? `@${c.principal}` : "Sem @ identificado", semArroba: !c, qtd: 0, venda: 0 };
    ec.qtd += v.qtd;
    ec.venda += v.preco;
    e.cri.set(ck, ec);
    mapa.set(chave, e);
  }
  const lista = [...mapa.values()].map(({ p, pedidos, cri }) => ({
    ...p,
    pedidos: pedidos.size,
    margem: p.venda > 0 ? (p.sobra / p.venda) * 100 : 0,
    criadores: [...cri.values()].sort((a, b) => Number(a.semArroba) - Number(b.semArroba) || b.venda - a.venda),
  }));
  return lista.sort((a, b) => valorOrdem(b, ordem) - valorOrdem(a, ordem));
}

// ---------- períodos (horário de Brasília) ----------

export type PeriodoId = "hoje" | "ontem" | "7d" | "30d" | "mes" | "mes_passado" | "custom";
export const PERIODOS: { id: PeriodoId; nome: string }[] = [
  { id: "hoje", nome: "Hoje" },
  { id: "ontem", nome: "Ontem" },
  { id: "7d", nome: "7 dias" },
  { id: "30d", nome: "30 dias" },
  { id: "mes", nome: "Este mês" },
  { id: "mes_passado", nome: "Mês passado" },
  { id: "custom", nome: "Escolher datas" },
];

export const hojeBR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
export const somarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00-03:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
};
const primeiroDoMes = (iso: string) => `${iso.slice(0, 8)}01`;

export function intervaloDoPeriodo(p: PeriodoId, hoje: string, de: string, ate: string): { de: string; ate: string } {
  switch (p) {
    case "hoje":
      return { de: hoje, ate: hoje };
    case "ontem":
      return { de: somarDias(hoje, -1), ate: somarDias(hoje, -1) };
    case "7d":
      return { de: somarDias(hoje, -6), ate: hoje };
    case "30d":
      return { de: somarDias(hoje, -29), ate: hoje };
    case "mes":
      return { de: primeiroDoMes(hoje), ate: hoje };
    case "mes_passado": {
      const ultimo = somarDias(primeiroDoMes(hoje), -1);
      return { de: primeiroDoMes(ultimo), ate: ultimo };
    }
    default:
      return { de: de || hoje, ate: ate || hoje };
  }
}
