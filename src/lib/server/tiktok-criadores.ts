import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { ttsRequest } from "@/lib/server/tiktok";
import { detalhesPedidosTT, MARKETPLACE_TT, type PedidoTT } from "@/lib/server/tiktok-pedidos";
import { atribuir, ehContaPropria, lerEntrada, listaDe, primeiro, teveVenda, texto, type Entrada, type Fonte, type PedidoAfiliado, type Resultado } from "@/lib/atribuicao-criador";
import { criadorConfirmado, lerCriador, rotuloCriador, textoCriador } from "@/lib/criador";

// Identifica o criador (@) das vendas de afiliado da TikTok Shop.
// O pedido e o extrato da TikTok não trazem o criador. Há dois caminhos:
//  1) Lista oficial de pedidos de afiliado (API "Search Seller Affiliate Orders"): traz o @ EXATO de cada pedido e se veio de LIVE,
//     vídeo ou vitrine. Precisa da permissão de afiliados no app; sem ela, o app cai no caminho 2.
//  2) Relatórios de vídeos e de LIVEs da loja (Analytics): trazem o @ e o que cada um vendeu no dia; o cruzamento com os pedidos do
//     dia está em lib/atribuicao-criador. Só vale se os dois relatórios foram lidos por inteiro; se os números não fecham, o pedido
//     fica sem @ (o app não chuta).
// Tudo aqui é leitura da TikTok; só grava na venda o @ do criador (e de onde veio: vídeo, LIVE ou vitrine).

type Acesso = { token: string; cipher: string | null };
type Bruto = Record<string, unknown>;
type Consulta = Record<string, string>;

const PERMISSAO = /scope|permission|not authori[sz]ed|\[105005\]|\[105001\]|access denied|no access/i;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const arredonda = (v: number) => Math.round(v * 100) / 100;

// Dia (AAAA-MM-DD) no fuso de Brasília
export const diaDoEpoch = (s: number) => new Date((s - 3 * 3600) * 1000).toISOString().slice(0, 10);
const maisDias = (dia: string, d: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);
const dataBR = (dia: string) => dia.split("-").reverse().join("/");
const janela = (dia: string): Consulta => ({ start_date_ge: dia, end_date_lt: maisDias(dia, 1), currency: "LOCAL", page_size: "50" });

// ---------- Contexto de uma rodada (guarda o que já foi lido e o relatório técnico) ----------

export type Exato = { criadores: string[]; tipos: string[] }; // @ e formato do conteúdo (LIVE, VIDEO, SHOP...) de cada SKU do pedido

export type Ctx = {
  ac: Acesso;
  prazo: number;
  relato: string[];
  memo: Map<string, { v: number; q: number }>;
  dias: Map<string, Promise<DiaAnalytics>>;
  exatos: Map<string, Promise<Map<string, Exato> | null>>;
  exatoErro: string; // preenchido quando a lista oficial de afiliados não pôde ser lida (não tenta de novo nesta rodada)
  produtos: Map<string, Promise<Set<string> | null>>;
  falhasProdutos: number;
  produtosOk: boolean;
  chamadas: number;
  erros: Map<string, string>;
  detalhar: boolean;
  detalhado: boolean;
};
export type DiaAnalytics = {
  dia: string;
  entradas: Entrada[];
  disponivelAte: string;
  videos: number;
  lives: number;
  proprias: number;
  completo: boolean; // os dois relatórios (vídeos e LIVEs) foram lidos por inteiro
  motivoIncompleto: string;
};

export function novoContexto(ac: Acesso, o: { orcamentoMs?: number; detalhar?: boolean } = {}): Ctx {
  return {
    ac,
    prazo: Date.now() + (o.orcamentoMs ?? 48_000),
    relato: [],
    memo: new Map(),
    dias: new Map(),
    exatos: new Map(),
    exatoErro: "",
    produtos: new Map(),
    falhasProdutos: 0,
    produtosOk: false,
    chamadas: 0,
    erros: new Map(),
    detalhar: o.detalhar ?? false,
    detalhado: false,
  };
}

// Versão enxuta de uma resposta, para o relatório (sem fotos/links e sem apelido ou código de conta dos criadores)
function enxuto(v: unknown, prof = 0): unknown {
  if (v === null || typeof v !== "object") return typeof v === "string" && v.length > 80 ? `${v.slice(0, 80)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 3).map((x) => enxuto(x, prof + 1));
  if (prof > 3) return "{…}";
  const o: Bruto = {};
  for (const [k, x] of Object.entries(v as Bruto)) {
    if (/avatar|cover|image|url|thumb|picture|icon/i.test(k)) continue;
    o[k] = /nick|open_id/i.test(k) ? "(omitido)" : enxuto(x, prof + 1);
  }
  return o;
}
const exemplo = (v: unknown, max = 1100) => JSON.stringify(enxuto(v)).slice(0, max);
const resumoConsulta = (q: Consulta) => ["account_type", "sort_field"].filter((k) => q[k]).map((k) => `${k}=${q[k]}`).join(" ") || "sem filtros extras";

// Chama um relatório (Analytics) testando as versões e variações de parâmetros até uma ser aceita; lembra a que funcionou
async function consultar(
  ctx: Ctx,
  chave: string,
  rota: (versao: string) => string,
  versoes: string[],
  variantes: Consulta[],
  extra: Consulta = {}
): Promise<{ d: Bruto; versao: string; consulta: Consulta } | null> {
  const memo = ctx.memo.get(chave);
  const combos = memo ? [memo] : versoes.flatMap((_, v) => variantes.map((__, q) => ({ v, q })));
  for (const c of combos) {
    if (Date.now() > ctx.prazo) {
      ctx.erros.set(chave, "o tempo da rodada acabou");
      return null;
    }
    const caminho = rota(versoes[c.v]);
    try {
      ctx.chamadas++;
      const d = await ttsRequest<Bruto>("GET", caminho, ctx.ac.token, { query: { ...variantes[c.q], ...extra }, shopCipher: ctx.ac.cipher });
      if (!memo) ctx.memo.set(chave, c);
      return { d, versao: versoes[c.v], consulta: variantes[c.q] };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      ctx.erros.set(chave, m);
      ctx.relato.push(`✗ GET ${caminho} (${resumoConsulta(variantes[c.q])}): ${m.slice(0, 240)}`);
      if (memo || PERMISSAO.test(m)) return null;
    }
  }
  return null;
}

// ---------- Relatórios de vídeos e LIVEs do dia ----------

async function listar(ctx: Ctx, dia: string, tipo: "video" | "live"): Promise<{ entradas: Entrada[]; disponivelAte: string; total: number; ok: boolean; erro: string }> {
  const w = janela(dia);
  const ordem = { sort_field: "gmv", sort_order: "DESC" };
  const video = tipo === "video";
  const rota = (v: string) => `/analytics/${v}/${video ? "shop_videos" : "shop_lives"}/performance`;
  // Versões: a LIVE mais nova é a 202609; as outras ficam de reserva
  const versoes = video ? ["202509", "202605", "202405"] : ["202609", "202509", "202512", "202605"];
  // Tipo de conta da documentação da TikTok: AFFILIATE_ACCOUNTS (criadores afiliados). "AFFILIATE" não existe lá: só de reserva.
  // LIVE exige o tipo de conta (não aceita "todas"); vídeo aceita sem filtro
  const variantes: Consulta[] = video
    ? [{ ...w, ...ordem, account_type: "AFFILIATE_ACCOUNTS" }, { ...w, account_type: "AFFILIATE_ACCOUNTS" }, { ...w, ...ordem }, { ...w }]
    : // A LIVE (202609) não aceita ordenar por gmv (erro 28001022 em 15/12/2026): a lista sem ordem vem primeiro, para não gastar uma chamada à toa
      [{ ...w, account_type: "AFFILIATE_ACCOUNTS" }, { ...w, ...ordem, account_type: "AFFILIATE_ACCOUNTS" }, { ...w, ...ordem, account_type: "AFFILIATE" }];
  const chave = video ? "videos" : "lives";
  const entradas: Entrada[] = [];
  let disponivelAte = "";
  let token = "";
  let total = 0;
  let ok = true;
  let erro = "";
  for (let pg = 0; pg < 6; pg++) {
    const r = await consultar(ctx, chave, rota, versoes, variantes, token ? { page_token: token } : {});
    if (!r) {
      ok = false;
      erro = (ctx.erros.get(chave) ?? "sem resposta").replace(/^TikTok Shop:\s*/, "").slice(0, 200);
      break;
    }
    const linhas = listaDe(r.d, video ? ["videos", "video_performances"] : ["live_stream_sessions", "lives", "live_sessions", "sessions", "live_performances"]);
    total += linhas.length;
    entradas.push(...linhas.map((x) => lerEntrada(tipo, x)));
    disponivelAte = disponivelAte || texto(r.d.latest_available_date).slice(0, 10);
    if (pg === 0)
      ctx.relato.push(
        `✓ GET ${rota(r.versao)} ${dia} (${resumoConsulta(r.consulta)}): ${linhas.length} ${video ? "vídeos" : "LIVEs"}${disponivelAte ? `, dados até ${disponivelAte}` : ""}${linhas[0] ? `; 1º: ${exemplo(linhas[0])}` : ""}`
      );
    token = texto(r.d.next_page_token);
    if (!token) break;
    if (pg === 5) {
      ok = false;
      erro = "mais de 300 itens no dia: a lista veio cortada";
    }
  }
  return { entradas, disponivelAte, total, ok, erro };
}

// Produtos que um vídeo divulga (null = a TikTok não deixou ler)
async function produtosDoVideo(ctx: Ctx, dia: string, id: string): Promise<Set<string> | null> {
  const k = `${dia}:${id}`;
  let p = ctx.produtos.get(k);
  if (!p) {
    p = (async () => {
      if (!ctx.produtosOk && ctx.falhasProdutos >= 3) return null;
      const r = await consultar(ctx, "videoprodutos", (v) => `/analytics/${v}/shop_videos/${encodeURIComponent(id)}/products/performance`, ["202509", "202405"], [janela(dia), { start_date_ge: dia, end_date_lt: maisDias(dia, 1) }]);
      if (!r) {
        ctx.falhasProdutos++;
        return null;
      }
      const lista = listaDe(r.d, ["products", "video_products", "product_performances"]);
      if (!ctx.produtosOk) ctx.relato.push(`✓ GET /analytics/${r.versao}/shop_videos/${id}/products/performance: ${lista.length} produtos${lista[0] ? `; 1º: ${exemplo(lista[0], 500)}` : ""}`);
      ctx.produtosOk = true;
      return new Set(lista.map((x) => texto(primeiro(x.id, x.product_id))).filter(Boolean));
    })();
    ctx.produtos.set(k, p);
  }
  return p;
}

// Detalhe de um vídeo (só para o relatório: mostra se a TikTok traz o criador ou os produtos com venda)
async function detalharVideo(ctx: Ctx, dia: string, id: string) {
  if (!ctx.detalhar || ctx.detalhado) return;
  ctx.detalhado = true;
  const r = await consultar(ctx, "videodetalhe", (v) => `/analytics/${v}/shop_videos/${encodeURIComponent(id)}/performance`, ["202509"], [{ start_date_ge: dia, end_date_lt: maisDias(dia, 1), currency: "LOCAL" }]);
  if (r) ctx.relato.push(`✓ GET /analytics/${r.versao}/shop_videos/${id}/performance: ${exemplo(r.d, 1500)}`);
}

export function diaAnalytics(ctx: Ctx, dia: string): Promise<DiaAnalytics> {
  let p = ctx.dias.get(dia);
  if (!p) {
    p = (async () => {
      const [v, l] = await Promise.all([listar(ctx, dia, "video"), listar(ctx, dia, "live")]);
      const todas = [...v.entradas, ...l.entradas];
      const proprias = todas.filter(ehContaPropria).length;
      const uteis = todas.filter((e) => teveVenda(e) && !ehContaPropria(e));
      // Produtos de cada vídeo com venda (até 25 por dia), 4 por vez
      const videos = uteis.filter((e) => e.tipo === "video" && e.id).slice(0, 25);
      for (let i = 0; i < videos.length; i += 4) {
        await Promise.all(
          videos.slice(i, i + 4).map(async (e) => {
            e.produtos = await produtosDoVideo(ctx, dia, e.id);
          })
        );
      }
      if (videos[0]) await detalharVideo(ctx, dia, videos[0].id);
      ctx.relato.push(
        `Dia ${dataBR(dia)}: ${v.total} vídeos e ${l.total} LIVEs na lista; ${uteis.length} de criadores com venda${proprias ? ` (${proprias} da própria loja, ignorados)` : ""}: ${
          uteis
            .slice(0, 12)
            .map((e) => `${e.tipo === "live" ? "LIVE" : "vídeo"} @${e.criador || "?"} ${e.pedidos} ped./${e.itens} un./R$ ${arredonda(e.gmv)}`)
            .join("; ") || "nenhum"
        }`
      );
      const motivoIncompleto = [!v.ok ? `vídeos (${v.erro})` : "", !l.ok ? `LIVEs (${l.erro})` : ""].filter(Boolean).join(" e ");
      if (motivoIncompleto) ctx.relato.push(`⚠ Dia ${dataBR(dia)}: relatório incompleto: ${motivoIncompleto}`);
      const disponivelAte = [v.disponivelAte, l.disponivelAte].filter(Boolean).sort()[0] ?? "";
      return { dia, entradas: todas, disponivelAte, videos: v.total, lives: l.total, proprias, completo: v.ok && l.ok, motivoIncompleto };
    })();
    ctx.dias.set(dia, p);
  }
  return p;
}

// ---------- Pedido da TikTok -> dados para o cruzamento ----------

function salaDaLive(v: unknown, nivel = 0): string {
  if (!v || typeof v !== "object" || nivel > 4) return "";
  if (Array.isArray(v)) {
    for (const x of v.slice(0, 20)) {
      const s = salaDaLive(x, nivel + 1);
      if (s) return s;
    }
    return "";
  }
  for (const [k, x] of Object.entries(v as Bruto)) {
    if (/^(live_room_id|live_id|room_id)$/i.test(k) && (typeof x === "string" || typeof x === "number") && String(x) && String(x) !== "0") return String(x);
  }
  for (const x of Object.values(v as Bruto)) {
    if (x && typeof x === "object") {
      const s = salaDaLive(x, nivel + 1);
      if (s) return s;
    }
  }
  return "";
}

export function paraAfiliado(p: PedidoTT, fixo?: { criador: string; tipo: Fonte }): PedidoAfiliado {
  const itens = (p.line_items ?? []).filter((it) => !it.is_gift && String(it.display_status ?? "").toUpperCase() !== "CANCELLED");
  let valorVendedor = 0;
  let valorComprador = 0;
  for (const it of itens) {
    const original = n(it.original_price);
    valorVendedor += original > 0 ? Math.max(original - n(it.seller_discount), 0) : n(it.sale_price);
    valorComprador += n(it.sale_price);
  }
  return {
    id: p.id,
    criadoEm: n(p.create_time),
    itens: itens.length,
    skus: new Set(itens.map((i) => String(i.sku_id ?? "")).filter(Boolean)).size,
    valorVendedor: arredonda(valorVendedor),
    valorComprador: arredonda(valorComprador),
    produtos: Array.from(new Set(itens.map((i) => String(i.product_id ?? "")).filter(Boolean))),
    salaLive: salaDaLive(p),
    frete: arredonda(n(p.payment?.shipping_fee)), // o relatório da TikTok pode contar o frete no valor vendido
    pago: arredonda(n(p.payment?.total_amount)), // total que o comprador pagou (produtos + frete - descontos)
    ...(fixo ? { fixo } : {}),
  };
}

// ---------- Lista oficial de pedidos de afiliado (o @ exato de cada pedido) ----------

// Formato do conteúdo do criador -> de onde veio a venda na tela do app
const CONTEUDO: Record<string, { fonte: Fonte; nome: string }> = {
  LIVE: { fonte: "live", nome: "LIVE" },
  PRE_LIVE: { fonte: "live", nome: "pré-LIVE" },
  VIDEO: { fonte: "video", nome: "vídeo" },
  SHOP: { fonte: "vitrine", nome: "vitrine" },
  PROMOTION_PAGE: { fonte: "", nome: "página de promoção" },
  LINKSHARE: { fonte: "", nome: "link compartilhado" },
};

// API "Search Seller Affiliate Orders" da TikTok: cada SKU do pedido traz o @ do criador e o formato do conteúdo (LIVE, VIDEO...).
// Precisa da permissão de afiliados no app. Sem ela (ou com qualquer erro) devolve null e o app cruza os relatórios de vídeos e LIVEs.
async function exatosDoDia(ctx: Ctx, dia: string): Promise<Map<string, Exato> | null> {
  if (ctx.exatoErro) return null;
  let p = ctx.exatos.get(dia);
  if (!p) {
    p = (async () => {
      const ge = Math.floor(Date.parse(`${dia}T00:00:00-03:00`) / 1000);
      const mapa = new Map<string, Exato>();
      let token = "";
      for (let pg = 0; pg < 8; pg++) {
        if (Date.now() > ctx.prazo) {
          ctx.exatoErro = "o tempo da rodada acabou";
          return null;
        }
        let d: Bruto;
        try {
          ctx.chamadas++;
          d = await ttsRequest<Bruto>("POST", "/affiliate_seller/202410/orders/search", ctx.ac.token, {
            query: { page_size: 50, ...(token ? { page_token: token } : {}) },
            body: { create_time_ge: ge, create_time_lt: ge + 86400 },
            shopCipher: ctx.ac.cipher,
          });
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          ctx.exatoErro = m;
          ctx.relato.push(`✗ POST /affiliate_seller/202410/orders/search: ${m.slice(0, 240)} (sem essa permissão a TikTok não diz o criador de cada pedido; o app cruza os relatórios de vídeos e LIVEs)`);
          return null;
        }
        const pedidos = listaDe(d, ["orders"]);
        for (const ped of pedidos) {
          const id = texto(ped.id);
          if (!id) continue;
          const e = mapa.get(id) ?? { criadores: [], tipos: [] };
          for (const sku of Array.isArray(ped.skus) ? (ped.skus as Bruto[]) : []) {
            const h = texto(sku.creator_username).replace(/^@/, "");
            if (h && !e.criadores.some((x) => x.toLowerCase() === h.toLowerCase())) e.criadores.push(h);
            const t = texto(sku.content_type).toUpperCase();
            if (t && !e.tipos.includes(t)) e.tipos.push(t);
          }
          mapa.set(id, e);
        }
        if (pg === 0) ctx.relato.push(`✓ POST /affiliate_seller/202410/orders/search ${dataBR(dia)}: ${pedidos.length} pedidos${d.total_count !== undefined ? ` (${n(d.total_count)} SKUs no dia)` : ""}${pedidos[0] ? `; 1º: ${exemplo(pedidos[0], 700)}` : ""}`);
        token = texto(d.next_page_token);
        if (!token) break;
        if (pg === 7) ctx.relato.push(`⚠ Lista oficial de afiliados de ${dataBR(dia)} cortada em 400 SKUs: pedidos que ficaram de fora aparecem como "não listados".`);
      }
      return mapa;
    })();
    ctx.exatos.set(dia, p);
  }
  return p;
}

function resultadoExato(id: string, e: Exato | undefined): Resultado {
  if (!e) return { pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: "A lista oficial de afiliados da TikTok não tem este pedido (não é venda de criador, ou a TikTok ainda não atualizou)." };
  if (!e.criadores.length) return { pedido: id, certeza: "nenhuma", criadores: [], fonte: "", motivo: "A TikTok lista o pedido como de afiliado, mas sem o @ do criador." };
  const fontes = new Set(e.tipos.map((t) => CONTEUDO[t]?.fonte ?? ""));
  const fonte: Fonte = fontes.size === 1 ? Array.from(fontes)[0] : "";
  const onde = e.tipos.map((t) => CONTEUDO[t]?.nome ?? t.toLowerCase()).join(" e ");
  return {
    pedido: id,
    certeza: e.criadores.length === 1 ? "certa" : "provavel",
    oficial: true,
    criadores: e.criadores,
    fonte,
    motivo: e.criadores.length === 1 ? `A lista oficial de afiliados da TikTok informa o criador deste pedido${onde ? ` (${onde})` : ""}.` : `A TikTok informa mais de um criador neste pedido (${e.criadores.map((h) => `@${h}`).join(", ")}).`,
  };
}

// ---------- Cruzamento com os relatórios de vídeos e LIVEs (quando a lista oficial não está disponível) ----------

async function porRelatorios(ctx: Ctx, ac: Acesso, dia: string, ids: string[], resp: RespostaDia, fixos: Map<string, { criador: string; tipo: Fonte }>): Promise<{ resultados: Resultado[]; lido: boolean }> {
  const detalhes = await detalhesPedidosTT(ac.token, ac.cipher, ids);
  const dados = detalhes.map((p) => paraAfiliado(p, fixos.get(p.id)));
  if (fixos.size) ctx.relato.push(`${fixos.size} pedido(s) deste dia já têm o criador confirmado pela TikTok: entram na conta como ponto fixo e não são alterados.`);
  for (const d of dados.slice(0, 15)) {
    const hora = new Date((d.criadoEm - 3 * 3600) * 1000).toISOString().slice(11, 16);
    ctx.relato.push(`Pedido ${d.id} (${hora}): ${d.itens} un., R$ ${d.valorVendedor} (comprador pagou R$ ${d.valorComprador}), produtos ${d.produtos.join(",") || "?"}${d.salaLive ? `, sala da LIVE ${d.salaLive}` : ""}`);
  }
  const nenhuma = (d: PedidoAfiliado, motivo: string): Resultado => ({ pedido: d.id, certeza: "nenhuma", criadores: [], fonte: "", motivo });

  const doDia = await diaAnalytics(ctx, dia);
  resp.disponivelAte = doDia.disponivelAte;
  const comVenda = doDia.entradas.filter((e) => teveVenda(e) && !ehContaPropria(e));
  // A TikTok escreve "dados até <dia anterior>" nos relatórios, mas em geral já traz as vendas do dia: em 15/12/2026 o relatório de LIVEs dizia
  // "até 14/12" e já listava a LIVE das 18h do dia 15 com as vendas certas. Esperar pelo aviso deixava o dia inteiro sem @ (e o robô da
  // madrugada tentava e desistia). Só espera quando o relatório está atrasado E não trouxe nenhuma venda do dia.
  const atrasado = !!doDia.disponivelAte && doDia.disponivelAte < dia;
  if (atrasado && !comVenda.length) {
    return { resultados: dados.map((d) => nenhuma(d, `A TikTok só atualizou os relatórios de vídeos e LIVEs até ${dataBR(doDia.disponivelAte)} e ainda não trouxe vendas de ${dataBR(dia)}. Tente de novo depois.`)), lido: false };
  }
  // Um dos relatórios não veio por inteiro (erro, tempo ou lista cortada): sem ele não dá para saber se a venda foi de uma LIVE ou de
  // um vídeo, e o app acabaria apontando o criador errado. Melhor deixar sem @ e tentar de novo.
  if (!doDia.completo) {
    return { resultados: dados.map((d) => nenhuma(d, `A TikTok não entregou por inteiro o relatório de ${doDia.motivoIncompleto}. Sem ele o app não arrisca o criador. Tente de novo.`)), lido: false };
  }

  // Conferência para o relatório: o pedido só informa a sala da LIVE quando a venda veio de uma LIVE?
  const comSala = dados.filter((d) => d.salaLive);
  const lives = comVenda.filter((e) => e.tipo === "live");
  ctx.relato.push(
    `Conferência das LIVEs: ${comSala.length} de ${dados.length} pedidos informam a sala da LIVE (${comSala.filter((d) => lives.some((e) => e.id === d.salaLive)).length} com a LIVE no relatório); os relatórios de LIVEs somam ${lives.reduce((t, e) => t + e.pedidos, 0)} pedido(s) e ${lives.reduce((t, e) => t + e.itens, 0)} un.`
  );
  const resultados = atribuir(dados, doDia.entradas);
  if (!atrasado) return { resultados, lido: doDia.entradas.length > 0 };

  // Relatório atrasado ("dados até" antes do dia): vale o que já chegou, mas
  //  - nada que já estava gravado é apagado (lido: false), porque o relatório pode estar incompleto;
  //  - se os relatórios não cobrem todos os pedidos do dia (o criador de algum pedido pode ainda não ter aparecido), o que não tem prova
  //    direta (sala da LIVE ou @ confirmado) fica só como "provável". As próximas rodadas refazem os prováveis e confirmam quando a TikTok fechar o dia.
  const pedidosRel = comVenda.reduce((t, e) => t + e.pedidos, 0);
  const itensRel = comVenda.reduce((t, e) => t + e.itens, 0);
  const cobre = pedidosRel >= dados.reduce((t, d) => t + Math.max(1, d.skus), 0) && itensRel >= dados.reduce((t, d) => t + Math.max(1, d.itens), 0);
  ctx.relato.push(
    cobre
      ? `Os relatórios dizem "dados até ${dataBR(doDia.disponivelAte)}", mas já trazem ${pedidosRel} pedido(s) e ${itensRel} un. de criadores em ${dataBR(dia)}, o bastante para os ${dados.length} pedidos de afiliado: usei o que já chegou.`
      : `Os relatórios dizem "dados até ${dataBR(doDia.disponivelAte)}" e trazem só ${pedidosRel} pedido(s) e ${itensRel} un. de criadores em ${dataBR(dia)} para ${dados.length} pedidos de afiliado: o que não tem prova direta fica como provável até a TikTok fechar o dia.`
  );
  const aviso = ` Os relatórios da TikTok ainda dizem "dados até ${dataBR(doDia.disponivelAte)}" e não cobrem todos os pedidos do dia; confirmo na próxima rodada.`;
  return {
    resultados: resultados.map((r) => (cobre || r.direto || r.certeza !== "certa" ? r : { ...r, certeza: "provavel" as const, motivo: r.motivo + aviso })),
    lido: false,
  };
}

// ---------- Rodada de um dia: lê as vendas de afiliado do dia, descobre o criador e grava ----------

export type ResultadoPedido = Resultado & { gravado: string };
export type RespostaDia = {
  dia: string;
  afiliados: number; // pedidos de afiliado no dia
  analisados: number; // pedidos que a rodada tentou identificar
  certos: number;
  provaveis: number;
  semDado: number;
  limpos: number; // @ gravados antes que os dados da TikTok não confirmam mais (foram apagados)
  disponivelAte: string;
  resultados: ResultadoPedido[];
  relato: string[];
  parou: string;
};


export async function identificarCriadoresDoDia(
  storeId: string,
  shopId: string,
  ac: Acesso,
  dia: string,
  o: { pedido?: string; refazer?: boolean; orcamentoMs?: number; detalhar?: boolean; ctx?: Ctx } = {}
): Promise<RespostaDia> {
  const admin = supabaseAdmin();
  const ctx = o.ctx ?? novoContexto(ac, { orcamentoMs: o.orcamentoMs, detalhar: o.detalhar });
  const resp: RespostaDia = { dia, afiliados: 0, analisados: 0, certos: 0, provaveis: 0, semDado: 0, limpos: 0, disponivelAte: "", resultados: [], relato: ctx.relato, parou: "" };

  if ((await admin.from("sales").select("affiliate_handle").limit(1)).error) throw new Error("Falta rodar a migração 20261216_afiliados_vendas.sql no Supabase (colunas de afiliado das vendas).");

  const inicio = new Date(`${dia}T00:00:00-03:00`).toISOString();
  const fim = new Date(`${dia}T23:59:59.999-03:00`).toISOString();
  const { data, error } = await admin
    .from("sales")
    .select("id, order_number, affiliate_fee, sale_origin, affiliate_handle")
    .eq("store_id", storeId)
    .eq("marketplace_id", MARKETPLACE_TT)
    .eq("ml_user_id", shopId)
    .gte("sold_at", inicio)
    .lte("sold_at", fim)
    .limit(3000);
  if (error) throw new Error(error.message);

  type Venda = { id: string; order_number: string | null; affiliate_fee: number | null; sale_origin: string | null; affiliate_handle: string | null };
  const porPedido = new Map<string, { handle: string; origem: string }>();
  const fixos = new Map<string, { criador: string; tipo: Fonte }>(); // pedidos com o @ confirmado pela TikTok
  for (const v of (data ?? []) as Venda[]) {
    const id = String(v.order_number ?? "");
    if (!id) continue;
    // Venda de afiliado = tem comissão de afiliado, está marcada como afiliado ou já tem criador gravado
    if (!(Number(v.affiliate_fee) > 0 || v.sale_origin === "afiliado" || !!lerCriador(v.affiliate_handle))) continue;
    const atual = porPedido.get(id) ?? { handle: "", origem: "" };
    porPedido.set(id, { handle: atual.handle || String(v.affiliate_handle ?? ""), origem: atual.origem || String(v.sale_origin ?? "") });
  }
  for (const [id, v] of Array.from(porPedido.entries())) {
    const c = lerCriador(v.handle);
    if (c?.confirmado) fixos.set(id, { criador: c.principal, tipo: (["live", "video", "vitrine"].includes(v.origem) ? v.origem : "") as Fonte });
  }
  resp.afiliados = porPedido.size;
  if (!porPedido.size) {
    ctx.relato.push(`Dia ${dataBR(dia)}: nenhuma venda de afiliado nas vendas importadas.`);
    return resp;
  }

  // Quais pedidos esta rodada precisa resolver: sem @, com @ só provável, ou todos quando o usuário manda refazer
  const alvo = new Set(
    Array.from(porPedido.entries())
      .filter(([id, v]) => !criadorConfirmado(v.handle)) // @ confirmado pela TikTok não se mexe, nem ao refazer
      .filter(([id, v]) => (o.pedido ? id === o.pedido : o.refazer || !v.handle || !!lerCriador(v.handle)?.provavel))
      .map(([id]) => id)
  );
  resp.analisados = alvo.size;
  if (!alvo.size) return resp;

  // 1º a lista oficial de pedidos de afiliado (@ exato); sem ela, o cruzamento com os relatórios de vídeos e LIVEs
  let resultados: Resultado[];
  let lido: boolean; // a TikTok entregou dados que valem para este dia (só então um @ antigo sem confirmação pode ser apagado)
  const exatos = await exatosDoDia(ctx, dia);
  if (exatos && exatos.size > 0) {
    resultados = Array.from(alvo).map((id) => resultadoExato(id, exatos.get(id)));
    lido = true;
  } else {
    if (exatos) ctx.relato.push(`A lista oficial de afiliados veio vazia em ${dataBR(dia)}; usando os relatórios de vídeos e LIVEs.`);
    // Todos os pedidos de afiliado do dia entram no cruzamento (cada um consome o que um criador vendeu)
    ({ resultados, lido } = await porRelatorios(ctx, ac, dia, Array.from(porPedido.keys()).slice(0, 150), resp, fixos));
  }

  // Grava só o que a rodada tinha de resolver
  const porId = new Map(resultados.map((r) => [r.pedido, r]));
  const atrasado = !!resp.disponivelAte && resp.disponivelAte < dia; // relatórios de vídeos/LIVEs ainda "até" um dia antes deste
  for (const id of Array.from(alvo)) {
    const r = porId.get(id);
    if (!r) continue;
    const atual = porPedido.get(id)!;
    // Com o relatório atrasado (pode estar incompleto), um @ certo que já estava gravado não é trocado nem rebaixado, nem ao refazer
    if (atrasado && atual.handle && !lerCriador(atual.handle)?.provavel) {
      resp.analisados--;
      continue;
    }
    let gravado = "";
    let apagou = false;
    if (r.certeza !== "nenhuma" && r.criadores.length) {
      const txt = textoCriador(r.criadores, r.certeza === "certa", !!r.oficial);
      // A origem (vídeo/LIVE/vitrine) só muda quando está vazia ou genérica ("afiliado"); ao refazer, também troca a que o app deduziu antes.
      // Quando o @ veio da lista oficial da TikTok, a origem dela vale sempre.
      const trocaOrigem = r.certeza === "certa" && !!r.fonte && (!!r.oficial || !atual.origem || atual.origem === "afiliado" || (!!o.refazer && ["video", "live", "vitrine"].includes(atual.origem)));
      const { error: erroGravar } = await admin
        .from("sales")
        .update({ affiliate_handle: txt, ...(trocaOrigem ? { sale_origin: r.fonte } : {}) })
        .eq("store_id", storeId)
        .eq("marketplace_id", MARKETPLACE_TT)
        .eq("order_number", id);
      if (erroGravar) ctx.relato.push(`✗ Não consegui gravar o criador do pedido ${id}: ${erroGravar.message}`);
      else gravado = txt;
    } else if (lido && atual.handle && (!!lerCriador(atual.handle)?.provavel || !!o.refazer)) {
      // O @ gravado antes (um palpite "provável", ou qualquer um ao refazer) não se confirma com os dados da TikTok: apaga em vez de
      // deixar um criador possivelmente errado no pedido
      const { error: erroApagar } = await admin
        .from("sales")
        .update({ affiliate_handle: null })
        .eq("store_id", storeId)
        .eq("marketplace_id", MARKETPLACE_TT)
        .eq("order_number", id);
      if (erroApagar) ctx.relato.push(`✗ Não consegui apagar o @ antigo do pedido ${id}: ${erroApagar.message}`);
      else {
        apagou = true;
        resp.limpos++;
      }
    }
    resp.resultados.push({ ...r, gravado });
    if (r.certeza === "certa") resp.certos++;
    else if (r.certeza === "provavel") resp.provaveis++;
    else resp.semDado++;
    const nomeFonte = r.fonte === "live" ? "LIVE" : r.fonte === "video" ? "vídeo" : r.fonte === "vitrine" ? "vitrine" : "";
    ctx.relato.push(
      `Pedido ${id}: ${r.certeza === "nenhuma" ? "criador não identificado" : `${r.certeza === "certa" ? "certo" : "provável"} ${r.criadores.map((h) => `@${h}`).join(" ou ")}${nomeFonte ? ` (${nomeFonte})` : ""}`} — ${r.motivo}${apagou ? ` O @ gravado antes (${rotuloCriador(atual.handle)}) foi apagado.` : ""}`
    );
  }
  if (Date.now() > ctx.prazo) resp.parou = "O tempo da rodada acabou antes de ler todos os relatórios.";
  return resp;
}

// Rodada para vários dias de uma loja (usada pela rotina diária): do mais recente para o mais antigo
export async function identificarPendentesTT(storeId: string, shopId: string, ac: Acesso, o: { dias: string[]; orcamentoMs: number }) {
  const inicio = Date.now();
  const ctx = novoContexto(ac, { orcamentoMs: o.orcamentoMs }); // um só contexto: a combinação de parâmetros que a TikTok aceitou serve para todos os dias
  const soma = { dias: 0, certos: 0, provaveis: 0, semDado: 0 };
  for (const dia of o.dias) {
    const restante = o.orcamentoMs - (Date.now() - inicio);
    if (restante < 6_000) break;
    const r = await identificarCriadoresDoDia(storeId, shopId, ac, dia, { ctx });
    soma.dias++;
    soma.certos += r.certos;
    soma.provaveis += r.provaveis;
    soma.semDado += r.semDado;
  }
  return soma;
}
