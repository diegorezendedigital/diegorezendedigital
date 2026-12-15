// Descobre qual criador (afiliado) fechou cada pedido da TikTok Shop.
//
// A TikTok não informa o criador no pedido nem no extrato financeiro. Ela informa, nos relatórios de vídeos e de LIVEs da loja
// (Analytics), o @ do criador, quanto cada vídeo/LIVE vendeu no dia (pedidos, unidades e valor) e, às vezes, quais produtos o vídeo
// divulga. Aqui esses números são cruzados com os pedidos de afiliado do mesmo dia: testam-se todas as formas de distribuir os
// pedidos entre os vídeos/LIVEs sem estourar o que cada um vendeu, e vale o que fecha melhor. Se só um criador é possível, ou se
// os números só batem com um, o @ é "certo"; se vários são possíveis, ficam os candidatos, marcados como "provável".
// Se os números não fecham de jeito nenhum, o pedido fica sem @: o app NÃO chuta (antes, nesse caso, apontava o único criador que
// aparecia nos relatórios e errava quando a venda era de uma LIVE que o relatório não trazia).
// Código puro (sem acesso a banco nem à TikTok), para poder ser testado.

export type Entrada = {
  tipo: "video" | "live";
  id: string;
  criador: string; // @ do criador, sem o arroba ("" quando a TikTok só informa um código)
  criadorId: string;
  conta: string; // AFFILIATE | OFFICIAL | MARKETING ... ("" quando não informado)
  titulo: string;
  pedidos: number; // pedidos (SKU) vendidos no dia
  itens: number; // unidades vendidas no dia
  gmv: number; // valor vendido no dia
  inicio: number; // início da LIVE / data da postagem do vídeo (segundos desde 1970)
  fim: number;
  produtos: Set<string> | null; // produtos que o vídeo divulga (null = a TikTok não informou)
};

export type PedidoAfiliado = {
  id: string;
  criadoEm: number; // segundos desde 1970
  itens: number; // unidades
  skus: number; // SKUs diferentes
  valorVendedor: number; // preço original − desconto do vendedor
  valorComprador: number; // preço pago pelo comprador pelos produtos
  produtos: string[]; // product_id da TikTok
  salaLive: string; // sala da LIVE, quando o pedido informa
};

export type Certeza = "certa" | "provavel" | "nenhuma";
export type Fonte = "video" | "live" | "vitrine" | "";
export type Resultado = { pedido: string; certeza: Certeza; criadores: string[]; fonte: Fonte; motivo: string };

// ---------- Leitura tolerante das respostas da TikTok (o nome dos campos muda entre versões) ----------

type Bruto = Record<string, unknown>;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
export const obj = (v: unknown): Bruto => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : {});
export const texto = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const primeiro = (...v: unknown[]) => v.find((x) => x !== undefined && x !== null && x !== "");
const dinheiro = (v: unknown) => (v && typeof v === "object" ? n(obj(v).amount ?? obj(v).value) : n(v));

// Segundos desde 1970 a partir de número (segundos ou milissegundos) ou data em texto
export function epoch(v: unknown): number {
  if (v === undefined || v === null || v === "") return 0;
  const num = Number(v);
  if (Number.isFinite(num) && num > 0) return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}

// Primeira lista de objetos da resposta (pelas chaves esperadas; senão, qualquer uma)
export function listaDe(d: Bruto, chaves: string[]): Bruto[] {
  for (const k of chaves) if (Array.isArray(d[k])) return d[k] as Bruto[];
  for (const v of Object.values(d)) if (Array.isArray(v) && v.length && typeof v[0] === "object") return v as Bruto[];
  return [];
}

// Onde a TikTok guarda os números de venda: o vídeo traz direto no item; a LIVE traz dentro de "sales_performance" e com outros
// nomes (live_attributed_*). Antes só o formato do vídeo era lido: toda LIVE virava "0 vendas" e saía do cruzamento.
const CAMADAS = ["sales_performance", "sales", "performance", "metrics"];
const NOMES = {
  video: {
    pedidos: ["sku_orders", "orders", "order_count", "live_attributed_sku_orders", "live_attributed_orders", "created_sku_orders"],
    itens: ["items_sold", "units_sold", "unit_sold", "live_attributed_items_sold"],
    gmv: ["gmv", "direct_gmv", "gmv_amount", "live_attributed_gmv", "live_gmv"],
  },
  live: {
    pedidos: ["live_attributed_sku_orders", "sku_orders", "live_attributed_orders", "orders", "order_count", "created_sku_orders"],
    itens: ["live_attributed_items_sold", "items_sold", "units_sold", "unit_sold"],
    gmv: ["live_attributed_gmv", "live_gmv", "gmv", "direct_gmv", "gmv_amount"],
  },
};

function achar(r: Bruto, nomes: string[]): unknown {
  const camadas = [r, ...CAMADAS.map((k) => obj(r[k]))];
  for (const nome of nomes) for (const c of camadas) if (c[nome] !== undefined && c[nome] !== null && c[nome] !== "") return c[nome];
  return undefined;
}

export function lerEntrada(tipo: "video" | "live", r: Bruto): Entrada {
  const c = obj(primeiro(r.creator, r.author, r.account, r.host));
  const nomes = NOMES[tipo];
  const handle = texto(primeiro(r.username, r.user_name, r.creator_username, r.unique_id, r.live_host, c.user_name, c.username, c.unique_id));
  return {
    tipo,
    id: texto(primeiro(r.id, r.video_id, r.live_id, r.room_id)),
    criador: handle.replace(/^@/, ""),
    criadorId: texto(primeiro(r.creator_id, c.creator_id, c.open_id, r.open_id, c.id)),
    conta: texto(primeiro(r.account_type, r.creator_type, r.author_type, c.author_type, c.account_type, c.type)).toUpperCase(),
    titulo: texto(primeiro(r.title, r.name)),
    pedidos: n(achar(r, nomes.pedidos)),
    itens: n(achar(r, nomes.itens)),
    gmv: dinheiro(achar(r, nomes.gmv)),
    inicio: epoch(primeiro(r.start_time, r.live_start_time, r.video_post_time, r.post_time, r.create_time)),
    fim: epoch(primeiro(r.end_time, r.live_end_time)),
    produtos: null,
  };
}

// Vídeo ou LIVE da própria loja (conta oficial ou de marketing) não é afiliado
export const ehContaPropria = (e: Entrada) => /^(OFFICIAL|MARKETING|SELF|OWN|SELLER)/i.test(e.conta);
export const teveVenda = (e: Entrada) => e.pedidos > 0 || e.itens > 0 || e.gmv > 0;

// ---------- Cruzamento ----------

const tolerancia = (g: number) => Math.max(0.5, g * 0.02);
const LIMITE_NOS = 300_000;

type Enumeracao = { melhores: number[][]; melhorPontos: number; total: number; viavel: Map<number, number>[]; cortado: boolean };

function enumerar(pedidos: PedidoAfiliado[], entradas: Entrada[], compat: boolean[][]): Enumeracao {
  const m = pedidos.length;
  const k = entradas.length;
  const atrib = new Array<number>(m).fill(-1);
  const itens = new Array<number>(k).fill(0);
  const skus = new Array<number>(k).fill(0);
  const vV = new Array<number>(k).fill(0);
  const vC = new Array<number>(k).fill(0);
  const viavel: Map<number, number>[] = pedidos.map(() => new Map());
  let melhorPontos = -Infinity;
  let melhores: number[][] = [];
  let total = 0;
  let nos = 0;
  let cortado = false;

  const pontuar = () => {
    let s = 0;
    for (let e = 0; e < k; e++) {
      if (itens[e] === 0) continue;
      const en = entradas[e];
      if (en.itens > 0 && itens[e] === en.itens) s += 2;
      if (en.pedidos > 0 && skus[e] === en.pedidos) s += 1;
      if (en.gmv > 0 && (Math.abs(vC[e] - en.gmv) <= tolerancia(en.gmv) || Math.abs(vV[e] - en.gmv) <= tolerancia(en.gmv))) s += 3;
    }
    for (let j = 0; j < m; j++) {
      const en = entradas[atrib[j]];
      if (en.produtos && en.produtos.size && pedidos[j].produtos.some((x) => en.produtos!.has(x))) s += 1;
      if (en.tipo === "live" && en.inicio > 0) {
        const fim = en.fim > 0 ? en.fim : en.inicio + 4 * 3600;
        if (pedidos[j].criadoEm >= en.inicio - 300 && pedidos[j].criadoEm <= fim + 2 * 3600) s += 1;
      }
    }
    return s;
  };

  const rec = (i: number) => {
    if (cortado) return;
    if (++nos > LIMITE_NOS) {
      cortado = true;
      return;
    }
    if (i === m) {
      total++;
      for (let j = 0; j < m; j++) viavel[j].set(atrib[j], (viavel[j].get(atrib[j]) ?? 0) + 1);
      const s = pontuar();
      if (s > melhorPontos) {
        melhorPontos = s;
        melhores = [atrib.slice()];
      } else if (s === melhorPontos && melhores.length < 500) melhores.push(atrib.slice());
      return;
    }
    const p = pedidos[i];
    for (let e = 0; e < k; e++) {
      if (!compat[i][e]) continue;
      const en = entradas[e];
      // Cada vídeo/LIVE vendeu no máximo o que o relatório diz (os pedidos do dia nunca passam disso)
      if (en.itens > 0 && itens[e] + p.itens > en.itens) continue;
      if (en.pedidos > 0 && skus[e] + p.skus > en.pedidos) continue;
      atrib[i] = e;
      itens[e] += p.itens;
      skus[e] += p.skus;
      vV[e] += p.valorVendedor;
      vC[e] += p.valorComprador;
      rec(i + 1);
      itens[e] -= p.itens;
      skus[e] -= p.skus;
      vV[e] -= p.valorVendedor;
      vC[e] -= p.valorComprador;
    }
    atrib[i] = -1;
  };
  rec(0);
  return { melhores, melhorPontos, total, viavel, cortado };
}

const arroba = (h: string) => `@${h}`;
const lista = (hs: string[]) => hs.map(arroba).join(", ");

// Resumo dos números do dia, para explicar por que não fecha
function resumoDia(ped: PedidoAfiliado[], ent: Entrada[]): string {
  const soma = (f: (e: Entrada) => number) => ent.reduce((t, e) => t + f(e), 0);
  const un = ped.reduce((t, p) => t + p.itens, 0);
  return `${ped.length} ${ped.length === 1 ? "pedido" : "pedidos"} de afiliado com ${un} un. contra ${ent.length} ${ent.length === 1 ? "vídeo/LIVE" : "vídeos/LIVEs"} com venda (${soma((e) => e.pedidos)} pedidos e ${soma((e) => e.itens)} un.)`;
}

export function atribuir(pedidosEntrada: PedidoAfiliado[], todas: Entrada[]): Resultado[] {
  const pedidos = pedidosEntrada.map((p) => ({ ...p, itens: Math.max(1, p.itens), skus: Math.max(1, p.skus) }));
  if (!pedidos.length) return [];
  const nenhuma = (p: PedidoAfiliado, motivo: string): Resultado => ({ pedido: p.id, certeza: "nenhuma", criadores: [], fonte: "", motivo });
  const entradas = todas.filter((e) => teveVenda(e) && !ehContaPropria(e));
  if (!entradas.length) return pedidos.map((p) => nenhuma(p, "A TikTok não listou vídeo nem LIVE de criador com venda nesse dia (os relatórios podem demorar até o dia seguinte)."));

  // Sala da LIVE informada no pedido: ligação direta
  const direto = new Map<string, Resultado>();
  for (const p of pedidos) {
    if (!p.salaLive) continue;
    const live = entradas.find((e) => e.tipo === "live" && e.id === p.salaLive && e.criador);
    if (live) direto.set(p.id, { pedido: p.id, certeza: "certa", criadores: [live.criador], fonte: "live", motivo: "O pedido informa a sala da LIVE e a TikTok diz quem transmitiu." });
  }
  const restantes = pedidos.filter((p) => !direto.has(p.id));
  const saida = new Map<string, Resultado>(direto);

  if (restantes.length) {
    // Compatibilidade por produto (só quando o vídeo informa os produtos). Se nenhum vídeo serve, ignora o produto.
    let compat = restantes.map((p) => entradas.map((e) => !e.produtos || !e.produtos.size || p.produtos.some((x) => e.produtos!.has(x))));
    const semProduto = compat.map((linha) => !linha.some(Boolean));
    compat = compat.map((linha, i) => (semProduto[i] ? linha.map(() => true) : linha));
    // Pedidos maiores primeiro: a busca corta mais cedo
    const ordem = restantes.map((_, i) => i).sort((a, b) => restantes[b].valorVendedor - restantes[a].valorVendedor);
    const ped = ordem.map((i) => restantes[i]);
    const comp = ordem.map((i) => compat[i]);

    const r = enumerar(ped, entradas, comp);
    if (r.total === 0) {
      // Não existe jeito de repartir os pedidos do dia entre os vídeos/LIVEs sem estourar o que cada um vendeu: ou falta venda nos
      // relatórios (LIVE, venda indireta, relatório atrasado) ou sobra pedido (cancelado, virada de dia). Apontar alguém seria chute.
      const motivo = r.cortado
        ? "A conta ficou grande demais (muitos pedidos e vídeos/LIVEs no mesmo dia) e o app não conseguiu confirmar quem vendeu."
        : `Os números dos relatórios da TikTok não fecham com os pedidos do dia (${resumoDia(ped, entradas)}). Sem certeza de quem vendeu, o app não chuta o criador.`;
      for (const p of ped) saida.set(p.id, nenhuma(p, motivo));
    } else {
      const contar = (sols: number[][], j: number) => {
        const c = new Map<string, number>();
        for (const s of sols) {
          const h = entradas[s[j]].criador;
          c.set(h, (c.get(h) ?? 0) + 1);
        }
        return c;
      };
      const porCriador = (mapa: Map<number, number>) => {
        const c = new Map<string, number>();
        for (const [e, q] of mapa) c.set(entradas[e].criador, (c.get(entradas[e].criador) ?? 0) + q);
        return c;
      };
      const criadoresDoDia = new Set(entradas.map((e) => e.criador));

      ped.forEach((p, j) => {
        const viaveis = porCriador(r.viavel[j]);
        if (!viaveis.size) {
          saida.set(p.id, nenhuma(p, "Os números dos vídeos/LIVEs do dia não fecham com este pedido."));
          return;
        }
        const nosMelhores = contar(r.melhores, j);
        const unanime = nosMelhores.size === 1;
        const evidencia = r.melhorPontos >= 3;
        const certa = !r.cortado && (viaveis.size === 1 || (unanime && evidencia));
        const ordemCriadores = [
          ...Array.from(nosMelhores.entries()).sort((a, b) => b[1] - a[1]).map(([h]) => h),
          ...Array.from(viaveis.entries()).sort((a, b) => b[1] - a[1]).map(([h]) => h).filter((h) => !nosMelhores.has(h)),
        ];
        const nomeados = ordemCriadores.filter(Boolean);
        if (!nomeados.length) {
          saida.set(p.id, nenhuma(p, "A TikTok informou o criador só por código, sem o @."));
          return;
        }
        // De onde veio a venda (vídeo ou LIVE) só vale quando todas as possibilidades do criador são do mesmo tipo
        const tipos = new Set<string>();
        for (const e of r.viavel[j].keys()) if (entradas[e].criador === nomeados[0]) tipos.add(entradas[e].tipo);
        const fonte: Fonte = tipos.size === 1 ? (tipos.has("live") ? "live" : "video") : "";
        let motivo: string;
        if (certa && criadoresDoDia.size === 1) motivo = `Foi o único criador com venda nesse dia (@${nomeados[0]}).`;
        else if (certa && viaveis.size === 1) motivo = `Só @${nomeados[0]} pode ter feito esta venda (quantidade, valor e produto do dia).`;
        else if (certa) motivo = `A quantidade e o valor vendidos por @${nomeados[0]} no dia batem com este pedido.`;
        else {
          motivo =
            nomeados.length === 1
              ? `Os relatórios da TikTok apontam @${nomeados[0]}, mas o app não conseguiu confirmar (conta grande demais ou venda de criador sem @ no relatório).`
              : `Mais de um criador vendeu nesse dia (${lista(nomeados)}) e a TikTok não diz qual deles fechou este pedido.`;
          if (semProduto[ordem[j]]) motivo += " Nenhum vídeo do dia divulga este produto, então o produto foi ignorado no cruzamento.";
        }
        saida.set(p.id, { pedido: p.id, certeza: certa ? "certa" : "provavel", criadores: certa ? [nomeados[0]] : nomeados.slice(0, 6), fonte: certa ? fonte : "", motivo });
      });
    }
  }
  return pedidosEntrada.map((p) => saida.get(p.id) ?? nenhuma(p, "Sem dados para cruzar."));
}
