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
  frete?: number; // frete que o comprador pagou (a TikTok pode somar no valor do relatório)
  pago?: number; // total que o comprador pagou no pedido (produtos, frete e impostos, menos descontos), quando a TikTok informa
  produtos: string[]; // product_id da TikTok
  salaLive: string; // sala da LIVE, quando o pedido informa
  fixo?: { criador: string; tipo: Fonte }; // criador já confirmado (lista oficial ou arquivo do Seller Center): vale como dado e só pode ser de um vídeo/LIVE dele
};

export type Certeza = "certa" | "provavel" | "nenhuma";
export type Fonte = "video" | "live" | "vitrine" | "";
// oficial: o @ veio da própria TikTok (lista oficial), não de um cruzamento
// direto: a ligação não depende de a TikTok ter fechado o dia (sala da LIVE no pedido, ou criador já confirmado)
export type Resultado = { pedido: string; certeza: Certeza; criadores: string[]; fonte: Fonte; motivo: string; oficial?: boolean; direto?: boolean };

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
  // Os relatórios da TikTok trazem a data/hora sem fuso ("2026-12-15 18:51:14") no horário de Brasília (o código da sala da LIVE confere:
  // a sala nasceu 25 s antes dessa hora, em Brasília). Sem isto, o servidor (UTC) lia 3 horas a menos e a janela de horário da LIVE ficava errada.
  const texto = String(v).trim();
  const semFuso = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.test(texto);
  const t = Date.parse(semFuso ? `${texto.slice(0, 10)}T${texto.length > 10 ? texto.slice(11) : "00:00:00"}-03:00` : texto);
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
//
// Como a conta é feita:
//  1. Pedidos iguais (mesmos itens, valores, produtos e horário) viram uma "classe". A conta é feita com classes, não com pedidos
//     soltos: 20 pedidos de R$ 59,90 não viram 20! combinações.
//  2. Para cada vídeo/LIVE do relatório, procura "pacotes": conjuntos de pedidos do dia cuja soma de unidades, de SKUs e de valor bate com
//     o que a TikTok diz que ele vendeu. Níveis de evidência: 4 = quantidade e valor batem ao centavo; 3 = quantidade bate e o valor
//     quase; 2 = só a quantidade (a TikTok não informou o valor, ou o valor do dia não bate com nenhum vídeo/LIVE); 1 = faltam poucas
//     unidades (a TikTok conta o pedido cancelado depois; o app não tem esse pedido na lista). LIVE só fica com pedido feito durante ela
//     ou logo depois.
//  3. Escolhe um pacote (ou nenhum) para cada vídeo/LIVE, de modo a explicar o maior número de pedidos com a evidência mais forte. Pedido
//     que sobra (venda de vitrine ou link, criador que a TikTok não listou) fica sem @ e NÃO derruba o resto do dia.
//  4. Vale o que aparece em TODAS as melhores combinações, e "certa" só quando nenhum outro criador poderia ter fechado o pedido:
//     o mesmo criador em todas as combinações e nenhum outro com pacote que use esse pedido; senão "provável", com os candidatos; sem
//     encaixe = sem @.
// A conta é dividida em grupos independentes (vídeos/LIVEs que disputam os mesmos pedidos) e tem limites de passos: se um grupo ficar
// grande demais, os pedidos dele ficam sem @ em vez de arriscar um criador errado.

const tolerancia = (g: number) => Math.max(0.5, g * 0.02); // "quase": 2%
const toleranciaExata = (ordens: number) => 0.03 + 0.01 * ordens; // "ao centavo" (a soma de vários pedidos arredonda cada um)
const MAX_PACOTES = 300; // mais pacotes que isso: o vídeo/LIVE é ambíguo demais para apontar pedidos
const LIMITE_ESTADOS = 200_000; // estados da conta de cada grupo
const LIMITE_SOLUCOES = 3_000; // melhores combinações que se examinam por grupo
const ANTES_LIVE = 10 * 60; // pedido feito até 10 min antes do início ainda pode ser da LIVE
const DEPOIS_LIVE = 90 * 60; // e até 1h30 depois do fim
const PESO = [0, 1, 1_000, 1_000_000, 1_000_000_000]; // peso de cada pedido explicado, por nível de evidência
const NV = 5; // formas de somar o valor de um pedido (a TikTok pode contar o valor de jeitos diferentes)
// Ajustes da conta (os testes mexem aqui para medir o que cada regra rende)
export const ajustes = { nivelMinimo: 1, contestarNaoExplicadas: true, limiteNos: 80_000 };

type Classe = {
  ids: string[];
  n: number;
  itens: number;
  skus: number;
  v: number[]; // valor do pedido de cada forma: comprador, vendedor, comprador+frete, vendedor+frete, total pago (NaN quando não informado)
  produtos: string[];
  sala: string;
  fixo: { criador: string; tipo: Fonte } | null;
  janela: boolean[]; // por vídeo/LIVE: o horário do pedido cabe na janela dele (sempre true para vídeo)
};

type Pacote = {
  q: [number, number][]; // [classe, unidades]
  ordens: number;
  nivel: 1 | 2 | 3 | 4;
  forte: boolean; // quantidade e valor batem ao centavo e nenhum produto foi ignorado
  peso: number;
};

type Estado = { e: Entrada; I: number | null; P: number | null; g: number[] | null; pacotes: Pacote[]; motivo: string };

const valoresDe = (p: PedidoAfiliado): number[] => {
  const f = p.frete ?? 0;
  const pago = p.pago ?? 0;
  return [p.valorComprador, p.valorVendedor, p.valorComprador + f, p.valorVendedor + f, pago > 0 ? pago : NaN];
};

function janelaLive(e: Entrada): [number, number] | null {
  if (e.tipo !== "live" || e.inicio <= 0) return null;
  const fim = e.fim > e.inicio ? e.fim : e.inicio + 4 * 3600;
  return [e.inicio - ANTES_LIVE, fim + DEPOIS_LIVE];
}

function agrupar(pedidos: PedidoAfiliado[], entradas: Entrada[]): Classe[] {
  const janelas = entradas.map(janelaLive);
  const mapa = new Map<string, Classe>();
  for (const p of pedidos) {
    const dentro = janelas.map((j) => !j || !p.criadoEm || (p.criadoEm >= j[0] && p.criadoEm <= j[1]));
    const prods = [...p.produtos].sort();
    const v = valoresDe(p);
    const chave = [p.skus, p.itens, v.map((x) => (Number.isNaN(x) ? "x" : Math.round(x * 100))).join(","), prods.join(","), p.salaLive, p.fixo ? `${p.fixo.criador.toLowerCase()}/${p.fixo.tipo}` : "", dentro.map((d) => (d ? 1 : 0)).join("")].join("|");
    let c = mapa.get(chave);
    if (!c) {
      c = { ids: [], n: 0, itens: p.itens, skus: p.skus, v, produtos: prods, sala: p.salaLive, fixo: p.fixo ?? null, janela: dentro };
      mapa.set(chave, c);
    }
    c.ids.push(p.id);
    c.n++;
  }
  return Array.from(mapa.values());
}

// A classe pode ser deste vídeo/LIVE? (horário da LIVE, sala informada no pedido e produtos que o vídeo divulga)
function serve(c: Classe, e: Entrada, i: number, ignorarProduto: boolean): boolean {
  if (!c.janela[i]) return false;
  if (c.sala && !(e.tipo === "live" && e.id === c.sala)) return false;
  if (c.fixo && (e.criador.toLowerCase() !== c.fixo.criador.toLowerCase() || (c.fixo.tipo && c.fixo.tipo !== e.tipo))) return false;
  if (!ignorarProduto && e.produtos && e.produtos.size && c.produtos.length && !c.produtos.some((x) => e.produtos!.has(x))) return false;
  return true;
}

type Faixa = { min: number; max: number };

// Todos os pacotes (conjuntos de pedidos) que fecham com o que o vídeo/LIVE vendeu. Só guarda o nível mais forte que existir.
function montarPacotes(st: Estado, classes: Classe[], compat: number[], soltas: Set<number>, preco: Faixa): { pacotes: Pacote[]; estouro: boolean } {
  const { I, P, g } = st;
  if (I === null && P === null) return { pacotes: [], estouro: false };
  const lista = compat.slice().sort((a, b) => classes[b].itens - classes[a].itens || classes[b].v[0] - classes[a].v[0]);
  const m = lista.length;
  const sufI = new Array<number>(m + 1).fill(0);
  const sufS = new Array<number>(m + 1).fill(0);
  for (let t = m - 1; t >= 0; t--) {
    const c = classes[lista[t]];
    sufI[t] = sufI[t + 1] + c.itens * c.n;
    sufS[t] = sufS[t + 1] + c.skus * c.n;
  }
  // Pedido cancelado depois conta no relatório e não está na lista: em vídeo/LIVE grande aceita faltar um pouco
  const folga = I !== null && P !== null && I >= 4 ? Math.min(3, Math.ceil(I * 0.12)) : 0;
  const plausivel = (falta: number, deficit: number) => deficit >= falta * preco.min * 0.7 - 1 && deficit <= falta * preco.max * 1.3 + 1;
  const excede = (s: number[]) => g !== null && s.every((x, v) => Number.isNaN(x) || Number.isNaN(g[v]) || x > g[v] + tolerancia(g[v]));

  const brutos: { x: [number, number][]; ordens: number; solta: boolean }[][] = [[], [], [], [], []]; // por nível de evidência
  const cheio = [false, false, false, false, false]; // nível com candidatos demais
  const x = new Array<number>(m).fill(0);
  let nos = 0;
  let estouro = false;

  const folha = (itens: number, skus: number, s: number[], ordens: number, solta: boolean) => {
    if (ordens === 0) return;
    const exato = (I === null || itens === I) && (P === null || skus === P);
    let nivel = 0;
    if (exato) {
      if (g === null) nivel = 2;
      else if (s.some((val, v) => Math.abs(val - g[v]) <= toleranciaExata(ordens))) nivel = 4;
      else if (s.some((val, v) => Math.abs(val - g[v]) <= tolerancia(g[v]))) nivel = 3;
      else nivel = 2;
    } else if (folga > 0 && I !== null && itens >= I - folga && itens < I && (P === null || (skus < P && P - skus <= I - itens))) {
      const falta = I - itens;
      nivel = g === null || s.some((val, v) => plausivel(falta, g[v] - val)) ? 1 : 0;
    }
    if (nivel === 0) return;
    if (brutos[nivel].length >= (nivel === 4 ? MAX_PACOTES : 1500)) {
      cheio[nivel] = true;
      return;
    }
    const sel: [number, number][] = [];
    for (let t = 0; t < m; t++) if (x[t] > 0) sel.push([lista[t], x[t]]);
    brutos[nivel].push({ x: sel, ordens, solta });
  };

  const rec = (pos: number, itens: number, skus: number, s: number[], ordens: number, solta: boolean) => {
    if (estouro) return;
    if (++nos > ajustes.limiteNos) {
      estouro = true;
      return;
    }
    if (I !== null && itens + sufI[pos] < I - folga) return;
    if (I === null && P !== null && skus + sufS[pos] < P) return;
    if (excede(s)) return;
    // Já fechou a quantidade: qualquer pedido a mais passaria do que o vídeo/LIVE vendeu
    if ((I !== null && itens === I && (P === null || skus === P)) || (I === null && P !== null && skus === P) || pos === m) {
      folha(itens, skus, s, ordens, solta);
      return;
    }
    const c = classes[lista[pos]];
    for (let q = 0; q <= c.n; q++) {
      const it = itens + q * c.itens;
      const sk = skus + q * c.skus;
      if (I !== null && it > I) break;
      if (P !== null && sk > P) break;
      x[pos] = q;
      rec(pos + 1, it, sk, q === 0 ? s : s.map((val, v) => val + q * c.v[v]), ordens + q, solta || (q > 0 && soltas.has(lista[pos])));
    }
    x[pos] = 0;
  };
  rec(0, 0, 0, new Array<number>(NV).fill(0), 0, false);
  if (estouro) return { pacotes: [], estouro: true };

  for (const nivel of [4, 3, 2, 1] as const) {
    if (!brutos[nivel].length && !cheio[nivel]) continue;
    if (cheio[nivel] || brutos[nivel].length > MAX_PACOTES) return { pacotes: [], estouro: true };
    return { pacotes: brutos[nivel].map((b) => ({ q: b.x, ordens: b.ordens, nivel, forte: nivel === 4 && !b.solta, peso: b.ordens * PESO[nivel] })), estouro: false };
  }
  return { pacotes: [], estouro: false };
}

type ResumoClasse = {
  soma: Map<string, number>; // criador -> fração média (entre as melhores combinações) dos pedidos da classe que ele explica
  fraco: number; // fração das melhores combinações em que a classe só tem evidência fraca
  tipos: Map<string, Set<string>>; // criador -> "live" / "video"
  exemplo: Map<string, Entrada>;
};
type Grupo = { ok: boolean; combinacoes: number; porClasse: Map<number, ResumoClasse> };

// Conta de um grupo de vídeos/LIVEs que disputam os mesmos pedidos: acha o maior número de pedidos explicados (programação dinâmica,
// lembrando estados repetidos: só importam as classes que as entradas seguintes ainda podem usar) e conta quantas das melhores
// combinações passam por cada escolha. Assim se sabe, sem listar uma a uma, quem aparece em todas.
function resolverGrupo(ents: Estado[], classes: Classe[], cls: number[]): Grupo {
  const local = new Map<number, number>();
  cls.forEach((c, i) => local.set(c, i));
  const n = ents.length;
  const pacs = ents.map((s) => s.pacotes.map((p) => ({ p, q: p.q.map(([c, u]) => [local.get(c)!, u] as [number, number]) })));
  // Classes que ainda interessam a partir da entrada i
  const relev: number[][] = new Array(n + 1);
  relev[n] = [];
  for (let i = n - 1; i >= 0; i--) {
    const conj = new Set<number>(relev[i + 1]);
    pacs[i].forEach(({ q }) => q.forEach(([c]) => conj.add(c)));
    relev[i] = Array.from(conj).sort((a, b) => a - b);
  }
  const chave = (i: number, rem: number[]) => `${i}|${relev[i].map((c) => rem[c]).join(",")}`;
  const memo = new Map<string, { melhor: number; qtd: number }>();
  let estouro = false;

  const cabe = (q: [number, number][], rem: number[]) => q.every(([c, u]) => rem[c] >= u);
  const tira = (q: [number, number][], rem: number[]) => q.forEach(([c, u]) => (rem[c] -= u));
  const devolve = (q: [number, number][], rem: number[]) => q.forEach(([c, u]) => (rem[c] += u));

  // Do estado (entrada i, o que resta de cada classe) para a frente: melhor total de pedidos explicados e quantas combinações chegam nele
  const depois = (i: number, rem: number[]): { melhor: number; qtd: number } => {
    if (i === n) return { melhor: 1 - 1, qtd: 1 };
    const k = chave(i, rem);
    const m = memo.get(k);
    if (m) return m;
    if (memo.size >= LIMITE_ESTADOS) {
      estouro = true;
      return { melhor: 0, qtd: 1 };
    }
    let melhor = -1;
    let qtd = 0;
    const tenta = (peso: number, prox: { melhor: number; qtd: number }) => {
      const v = peso + prox.melhor;
      if (v > melhor) {
        melhor = v;
        qtd = prox.qtd;
      } else if (v === melhor) qtd += prox.qtd;
    };
    tenta(0, depois(i + 1, rem));
    for (const { p, q } of pacs[i]) {
      if (!cabe(q, rem)) continue;
      tira(q, rem);
      tenta(p.peso, depois(i + 1, rem));
      devolve(q, rem);
    }
    const r = { melhor, qtd };
    memo.set(k, r);
    return r;
  };

  const rem0 = cls.map((c) => classes[c].n);
  const topo = depois(0, rem0.slice());
  const porClasse = new Map<number, ResumoClasse>();
  const g: Grupo = { ok: !estouro, combinacoes: topo.qtd, porClasse };
  if (estouro) return g;

  // Para a frente: só os estados que estão em alguma melhor combinação; cada escolha recebe o número de melhores combinações que passam por ela
  type Camada = Map<string, { rem: number[]; qtd: number }>;
  let atual: Camada = new Map([[chave(0, rem0), { rem: rem0.slice(), qtd: 1 }]]);
  for (let i = 0; i < n; i++) {
    const prox: Camada = new Map();
    const alvo = new Map<string, number>();
    for (const { rem, qtd } of atual.values()) {
      const aqui = depois(i, rem).melhor;
      const opcoes: ({ p: Pacote; q: [number, number][] } | null)[] = [null, ...pacs[i].filter(({ q }) => cabe(q, rem))];
      for (const o of opcoes) {
        if (o) tira(o.q, rem);
        const seguinte = depois(i + 1, rem);
        const k2 = chave(i + 1, rem);
        const rem2 = rem.slice();
        if (o) devolve(o.q, rem);
        if ((o ? o.p.peso : 0) + seguinte.melhor !== aqui) continue; // esta escolha não leva a uma das melhores combinações
        const passam = qtd * seguinte.qtd; // combinações (melhores) que passam por esta escolha
        if (o) {
          const peso = passam / topo.qtd;
          for (const [c, u] of o.q) {
            const global = cls[c];
            const r = porClasse.get(global) ?? { soma: new Map(), fraco: 0, tipos: new Map(), exemplo: new Map() };
            const nome = ents[i].e.criador;
            r.soma.set(nome, (r.soma.get(nome) ?? 0) + (peso * u) / classes[global].n);
            if (!o.p.forte) r.fraco += peso;
            const t = r.tipos.get(nome) ?? new Set<string>();
            t.add(ents[i].e.tipo);
            r.tipos.set(nome, t);
            if (!r.exemplo.has(nome)) r.exemplo.set(nome, ents[i].e);
            porClasse.set(global, r);
          }
        }
        const ja = prox.get(k2);
        if (ja) ja.qtd += qtd;
        else prox.set(k2, { rem: rem2, qtd });
        alvo.set(k2, 1);
      }
    }
    atual = prox;
  }
  return g;
}

const arroba = (h: string) => `@${h}`;
const lista = (hs: string[]) => hs.map(arroba).join(", ");
const reais = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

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

  const saida = new Map<string, Resultado>();
  // O que cada vídeo/LIVE ainda tem para explicar (a sala da LIVE informada no pedido liga direto e já gasta uma parte)
  const ests: Estado[] = entradas.map((e) => ({ e, I: e.itens > 0 ? e.itens : null, P: e.pedidos > 0 ? e.pedidos : null, g: e.gmv > 0 ? new Array<number>(NV).fill(e.gmv) : null, pacotes: [], motivo: "" }));

  // Sala da LIVE informada no pedido: ligação direta
  for (const p of pedidos) {
    if (!p.salaLive) continue;
    const i = entradas.findIndex((e) => e.tipo === "live" && e.id === p.salaLive && e.criador);
    if (i < 0) continue;
    saida.set(p.id, { pedido: p.id, certeza: "certa", criadores: [entradas[i].criador], fonte: "live", motivo: "O pedido informa a sala da LIVE e a TikTok diz quem transmitiu.", direto: true });
    const s = ests[i];
    if (s.I !== null) s.I = Math.max(0, s.I - p.itens);
    if (s.P !== null) s.P = Math.max(0, s.P - p.skus);
    if (s.g) {
      const v = valoresDe(p);
      s.g = s.g.map((x, k) => Math.max(0, x - v[k]));
    }
  }
  // Venda de vitrine já confirmada não faz parte de nenhum vídeo/LIVE do relatório: fica fora da conta
  for (const p of pedidos) {
    if (!saida.has(p.id) && p.fixo?.tipo === "vitrine") saida.set(p.id, { pedido: p.id, certeza: "certa", criadores: [p.fixo.criador], fonte: "vitrine", motivo: "O criador já foi confirmado (vitrine).", direto: true });
  }
  // Criador já confirmado pela TikTok (lista oficial ou arquivo do Seller Center): o pedido é dele. Se só um vídeo/LIVE desse criador pode ter
  // vendido o pedido, gasta uma parte dele (como na sala da LIVE) e o pedido sai da conta, para os outros pedidos não disputarem o que já foi
  // usado. Se houver mais de um, o pedido continua na conta, preso aos vídeos/LIVEs desse criador.
  for (const p of pedidos) {
    if (saida.has(p.id) || !p.fixo) continue;
    const nome = p.fixo.criador.toLowerCase();
    const cand: number[] = [];
    entradas.forEach((e, i) => {
      if (e.criador.toLowerCase() !== nome || (p.fixo!.tipo && p.fixo!.tipo !== e.tipo)) return;
      const j = janelaLive(e);
      if (j && p.criadoEm && (p.criadoEm < j[0] || p.criadoEm > j[1])) return;
      cand.push(i);
    });
    if (cand.length > 1) continue;
    saida.set(p.id, { pedido: p.id, certeza: "certa", criadores: [p.fixo.criador], fonte: p.fixo.tipo, motivo: "O criador deste pedido já foi confirmado pela TikTok.", direto: true });
    if (cand.length === 1) {
      const s = ests[cand[0]];
      if (s.I !== null) s.I = Math.max(0, s.I - p.itens);
      if (s.P !== null) s.P = Math.max(0, s.P - p.skus);
      if (s.g) {
        const v = valoresDe(p);
        s.g = s.g.map((x, k) => Math.max(0, x - v[k])); // total pago desconhecido (NaN): essa forma de somar deixa de valer para o vídeo/LIVE
      }
    }
  }
  const restantes = pedidos.filter((p) => !saida.has(p.id));

  if (restantes.length) {
    const classes = agrupar(restantes, entradas);
    // Preço por unidade mais baixo e mais alto do dia (para saber se um pedido cancelado "cabe" na diferença de valor)
    const preco: Faixa = { min: Infinity, max: 0 };
    for (const c of classes) {
      preco.min = Math.min(preco.min, Math.min(c.v[0], c.v[1]) / c.itens);
      preco.max = Math.max(preco.max, Math.max(c.v[0], c.v[1]) / c.itens);
    }
    if (!Number.isFinite(preco.min)) preco.min = 0;

    // Classe que nenhum vídeo divulga (pelos produtos): o produto é ignorado para ela, mas o pacote deixa de ser "forte"
    const soltas = new Set<number>();
    const compat: number[][] = entradas.map(() => []);
    classes.forEach((c, k) => {
      const estrito = entradas.map((e, i) => serve(c, e, i, false));
      if (estrito.some(Boolean)) {
        estrito.forEach((ok, i) => ok && compat[i].push(k));
        return;
      }
      const solto = entradas.map((e, i) => serve(c, e, i, true));
      if (solto.some(Boolean)) {
        soltas.add(k);
        solto.forEach((ok, i) => ok && compat[i].push(k));
      }
    });

    ests.forEach((s, i) => {
      if ((s.I === 0 && s.P === 0) || !compat[i].length) return; // tudo já foi ligado direto, ou nenhum pedido serve a este vídeo/LIVE
      const r = montarPacotes(s, classes, compat[i], soltas, preco);
      if (r.estouro) s.motivo = `${s.e.tipo === "live" ? "a LIVE" : "o vídeo"} de @${s.e.criador || "?"} tem combinações demais com os pedidos do dia`;
      s.pacotes = r.pacotes.length && r.pacotes[0].nivel < ajustes.nivelMinimo ? [] : r.pacotes;
    });
    // Se algum vídeo/LIVE fechou com o valor, o valor do relatório vale: quem só bate a quantidade, com valor diferente, é coincidência.
    // Se nenhum fechou o valor, o relatório pode contar o valor de outro jeito: então a quantidade sozinha ainda serve (como "provável").
    if (ests.some((s) => s.pacotes.length && s.pacotes[0].nivel >= 3)) {
      ests.forEach((s) => {
        if (s.g && s.pacotes.length && s.pacotes[0].nivel === 2) s.pacotes = [];
      });
    }

    // Quem pode ter vendido cada classe (qualquer vídeo/LIVE com pacote que a use, ou que ficou grande demais para a conta)
    const donos = new Map<number, Set<string>>();
    const marcar = (k: number, h: string) => {
      const d = donos.get(k) ?? new Set<string>();
      d.add(h);
      donos.set(k, d);
    };
    ests.forEach((s, i) => {
      s.pacotes.forEach((p) => p.q.forEach(([k]) => marcar(k, s.e.criador)));
      if (s.motivo) compat[i].forEach((k) => marcar(k, s.e.criador));
      // Vídeo/LIVE sem nenhum pacote (algo no relatório dele não bate: pedido cancelado, por exemplo) também pode ser o dono de um pedido que caiba nele
      if (ajustes.contestarNaoExplicadas && !s.pacotes.length && !s.motivo) {
        compat[i].forEach((k) => {
          const c = classes[k];
          if ((s.I === null || c.itens <= s.I) && (s.P === null || c.skus <= s.P) && (!s.g || c.v.some((val, v) => val <= s.g![v] + tolerancia(s.g![v])))) marcar(k, s.e.criador);
        });
      }
    });

    // Grupos independentes: vídeos/LIVEs ligados pelos mesmos pedidos
    const pai = new Map<string, string>();
    const raiz = (a: string): string => {
      const p = pai.get(a) ?? a;
      if (p === a) return a;
      const r = raiz(p);
      pai.set(a, r);
      return r;
    };
    const une = (a: string, b: string) => pai.set(raiz(a), raiz(b));
    ests.forEach((s, i) => s.pacotes.forEach((p) => p.q.forEach(([k]) => une(`e${i}`, `c${k}`))));
    const grupos = new Map<string, { ents: number[]; cls: Set<number> }>();
    ests.forEach((s, i) => {
      if (!s.pacotes.length) return;
      const r = raiz(`e${i}`);
      const g = grupos.get(r) ?? { ents: [], cls: new Set<number>() };
      g.ents.push(i);
      s.pacotes.forEach((p) => p.q.forEach(([k]) => g.cls.add(k)));
      grupos.set(r, g);
    });

    const resumos = new Map<number, ResumoClasse>();
    const estourou = new Set<number>();
    const combinacoes = new Map<number, number>(); // quantas melhores combinações o grupo da classe tem
    for (const g of grupos.values()) {
      const ordem = g.ents.slice().sort((a, b) => ests[a].pacotes.length - ests[b].pacotes.length);
      const r = resolverGrupo(ordem.map((i) => ests[i]), classes, Array.from(g.cls));
      if (!r.ok) {
        g.cls.forEach((k) => estourou.add(k));
        continue;
      }
      r.porClasse.forEach((v, k) => resumos.set(k, v));
      g.cls.forEach((k) => combinacoes.set(k, r.combinacoes));
    }

    const motivoSem = `Os números dos relatórios da TikTok não fecham com este pedido (${resumoDia(restantes, entradas)}). Pode ser venda de vitrine ou link, de criador que a TikTok não listou, ou pedido cancelado. Sem certeza de quem vendeu, o app não chuta o criador.`;
    classes.forEach((c, k) => {
      const r = resumos.get(k);
      let res: (id: string) => Resultado;
      if (estourou.has(k)) {
        res = (id) => ({ pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: "A conta ficou grande demais (muitos vídeos/LIVEs com os mesmos pedidos) e o app não conseguiu confirmar quem vendeu." });
      } else if (!r) {
        const livePerdida = c.sala ? ` A LIVE do pedido (sala ${c.sala}) não está no relatório de LIVEs do dia.` : "";
        const grandes = ests.filter((s) => s.motivo).map((s) => s.motivo);
        res = (id) => ({ pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: `${motivoSem}${livePerdida}${grandes.length ? ` (${grandes.slice(0, 2).join("; ")}.)` : ""}` });
      } else {
        const nomes = Array.from(r.soma.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        const cobertura = nomes.reduce((t, [, f]) => t + f, 0); // fração média dos pedidos da classe que alguém explica
        const nomeados = nomes.filter(([h]) => h);
        const possiveis = donos.get(k) ?? new Set<string>();
        const dono = nomeados.find(([, f]) => f >= 1 - 1e-9); // explica a classe inteira em todas as melhores combinações
        const disputado = Array.from(possiveis).some((h) => !dono || h !== dono[0]); // outro vídeo/LIVE também poderia ter vendido
        const muitas = (combinacoes.get(k) ?? 0) > 1_000_000; // tantas combinações que a conta não garante que o criador seja sempre o mesmo
        if (dono && r.fraco < 1e-12 && !disputado && !muitas) {
          const h = dono[0];
          const tipos = r.tipos.get(h) ?? new Set<string>();
          const fonte: Fonte = tipos.size === 1 ? (tipos.has("live") ? "live" : "video") : "";
          const e = r.exemplo.get(h)!;
          res = (id) => ({ pedido: id, certeza: "certa", criadores: [h], fonte, motivo: `Fecha exato com ${e.tipo === "live" ? "a LIVE" : "o vídeo"} de @${h} (${e.itens} un. e ${reais(e.gmv)} no dia): nenhum outro vídeo/LIVE do dia serve a este pedido.` });
        } else if (cobertura >= 0.5 && nomeados.length) {
          const hs = [...nomeados.map(([h]) => h), ...Array.from(possiveis).filter((h) => h && !r.soma.has(h)).sort()].slice(0, 6);
          const motivo =
            hs.length > 1
              ? `Mais de um criador pode ter fechado este pedido (${lista(hs)}): os números do dia batem com mais de um e a TikTok não diz qual foi.`
              : dono
                ? `Os relatórios apontam @${hs[0]}, mas a conta não fecha exata (pedido cancelado depois, valor diferente ou produto que o vídeo não lista), então fica como provável.`
                : `Os relatórios apontam @${hs[0]}, mas a conta não garante qual dos pedidos parecidos do dia é dele, então fica como provável.`;
          res = (id) => ({ pedido: id, certeza: "provavel", criadores: hs, fonte: "", motivo });
        } else if (!nomeados.length && cobertura >= 0.5) {
          res = (id) => ({ pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: "A TikTok informou o criador só por código, sem o @." });
        } else {
          res = (id) => ({ pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: motivoSem });
        }
      }
      for (const id of c.ids) saida.set(id, res(id));
    });
  }
  return pedidosEntrada.map((p) => saida.get(p.id) ?? nenhuma(p, "Sem dados para cruzar."));
}
