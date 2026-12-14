import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { ttsRequest } from "@/lib/server/tiktok";
import { detalhesPedidosTT, MARKETPLACE_TT, type PedidoTT } from "@/lib/server/tiktok-pedidos";
import { atribuir, ehContaPropria, lerEntrada, listaDe, primeiro, teveVenda, texto, type Entrada, type PedidoAfiliado, type Resultado } from "@/lib/atribuicao-criador";
import { lerCriador, textoCriador } from "@/lib/criador";

// Identifica o criador (@) das vendas de afiliado da TikTok Shop.
// O pedido e o extrato da TikTok não trazem o criador. Os relatórios de vídeos e de LIVEs da loja (Analytics, permissão que o app já tem)
// trazem o @, o que cada um vendeu no dia e, às vezes, os produtos: o cruzamento com os pedidos do dia está em lib/atribuicao-criador.
// Tudo aqui é leitura da TikTok; só grava na venda o @ do criador (e de onde veio: vídeo ou LIVE).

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

export type Ctx = {
  ac: Acesso;
  prazo: number;
  relato: string[];
  memo: Map<string, { v: number; q: number }>;
  dias: Map<string, Promise<DiaAnalytics>>;
  produtos: Map<string, Promise<Set<string> | null>>;
  falhasProdutos: number;
  produtosOk: boolean;
  chamadas: number;
  erros: Map<string, string>;
  detalhar: boolean;
  detalhado: boolean;
};
export type DiaAnalytics = { dia: string; entradas: Entrada[]; disponivelAte: string; videos: number; lives: number; proprias: number };

export function novoContexto(ac: Acesso, o: { orcamentoMs?: number; detalhar?: boolean } = {}): Ctx {
  return {
    ac,
    prazo: Date.now() + (o.orcamentoMs ?? 48_000),
    relato: [],
    memo: new Map(),
    dias: new Map(),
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

async function listar(ctx: Ctx, dia: string, tipo: "video" | "live"): Promise<{ entradas: Entrada[]; disponivelAte: string; total: number }> {
  const w = janela(dia);
  const ordem = { sort_field: "gmv", sort_order: "DESC" };
  const video = tipo === "video";
  const rota = (v: string) => `/analytics/${v}/${video ? "shop_videos" : "shop_lives"}/performance`;
  const versoes = video ? ["202509", "202605", "202405"] : ["202509", "202512", "202605"];
  // LIVE exige o tipo de conta (não aceita "todas"); vídeo aceita sem filtro
  const variantes: Consulta[] = video
    ? [{ ...w, ...ordem, account_type: "AFFILIATE" }, { ...w, ...ordem, account_type: "AFFILIATE_ACCOUNTS" }, { ...w, ...ordem }, { ...w }]
    : [{ ...w, ...ordem, account_type: "AFFILIATE" }, { ...w, account_type: "AFFILIATE" }, { ...w, ...ordem, account_type: "AFFILIATE_ACCOUNTS" }];
  const chave = video ? "videos" : "lives";
  const entradas: Entrada[] = [];
  let disponivelAte = "";
  let token = "";
  let total = 0;
  for (let pg = 0; pg < 6; pg++) {
    const r = await consultar(ctx, chave, rota, versoes, variantes, token ? { page_token: token } : {});
    if (!r) break;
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
  }
  return { entradas, disponivelAte, total };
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
      return { dia, entradas: todas, disponivelAte: v.disponivelAte || l.disponivelAte, videos: v.total, lives: l.total, proprias };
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

export function paraAfiliado(p: PedidoTT): PedidoAfiliado {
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
  const resp: RespostaDia = { dia, afiliados: 0, analisados: 0, certos: 0, provaveis: 0, semDado: 0, disponivelAte: "", resultados: [], relato: ctx.relato, parou: "" };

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
  for (const v of (data ?? []) as Venda[]) {
    const id = String(v.order_number ?? "");
    if (!id) continue;
    // Venda de afiliado = tem comissão de afiliado, está marcada como afiliado ou já tem criador gravado
    if (!(Number(v.affiliate_fee) > 0 || v.sale_origin === "afiliado" || !!lerCriador(v.affiliate_handle))) continue;
    const atual = porPedido.get(id) ?? { handle: "", origem: "" };
    porPedido.set(id, { handle: atual.handle || String(v.affiliate_handle ?? ""), origem: atual.origem || String(v.sale_origin ?? "") });
  }
  resp.afiliados = porPedido.size;
  if (!porPedido.size) {
    ctx.relato.push(`Dia ${dataBR(dia)}: nenhuma venda de afiliado nas vendas importadas.`);
    return resp;
  }

  // Quais pedidos esta rodada precisa resolver
  const alvo = new Set(
    Array.from(porPedido.entries())
      .filter(([id, v]) => (o.pedido ? id === o.pedido : o.refazer || !v.handle || !!lerCriador(v.handle)?.provavel))
      .map(([id]) => id)
  );
  resp.analisados = alvo.size;
  if (!alvo.size) return resp;

  // Todos os pedidos de afiliado do dia entram no cruzamento (cada um consome o que um criador vendeu)
  const ids = Array.from(porPedido.keys()).slice(0, 150);
  const detalhes = await detalhesPedidosTT(ac.token, ac.cipher, ids);
  const dados = detalhes.map(paraAfiliado);
  for (const d of dados.slice(0, 15)) {
    const hora = new Date((d.criadoEm - 3 * 3600) * 1000).toISOString().slice(11, 16);
    ctx.relato.push(`Pedido ${d.id} (${hora}): ${d.itens} un., R$ ${d.valorVendedor} (comprador pagou R$ ${d.valorComprador}), produtos ${d.produtos.join(",") || "?"}${d.salaLive ? `, sala da LIVE ${d.salaLive}` : ""}`);
  }

  const doDia = await diaAnalytics(ctx, dia);
  resp.disponivelAte = doDia.disponivelAte;
  let resultados = atribuir(dados, doDia.entradas);

  // Pedido na virada do dia: o relatório pode contar no dia vizinho (fuso). Só serve como "provável".
  const vizinho = new Map<string, DiaAnalytics>();
  for (let i = 0; i < resultados.length; i++) {
    const r = resultados[i];
    const d = dados[i];
    if (r.certeza !== "nenhuma" || !d) continue;
    const hora = Math.floor(((d.criadoEm - 3 * 3600) % 86400) / 3600);
    const dv = hora < 4 ? maisDias(dia, -1) : hora >= 20 ? maisDias(dia, 1) : "";
    if (!dv) continue;
    if (!vizinho.has(dv)) vizinho.set(dv, await diaAnalytics(ctx, dv));
    const rv = atribuir([d], vizinho.get(dv)!.entradas)[0];
    if (rv && rv.certeza !== "nenhuma") resultados[i] = { ...rv, certeza: "provavel", motivo: `Pedido feito perto da meia-noite; o relatório da TikTok do dia ${dataBR(dv)} tem esta venda. ${rv.motivo}` };
  }

  // Sem dados: explica o porquê (erro da TikTok ou relatório ainda não atualizado)
  const erroLista = ctx.erros.get("videos") || ctx.erros.get("lives") || "";
  const atrasado = !!resp.disponivelAte && resp.disponivelAte < dia;
  resultados = resultados.map((r) => {
    if (r.certeza !== "nenhuma") return r;
    if (atrasado) return { ...r, motivo: `A TikTok só atualizou os relatórios de vídeos e LIVEs até ${dataBR(resp.disponivelAte)}. Tente de novo depois.` };
    if (!doDia.entradas.length && erroLista) return { ...r, motivo: `A TikTok não deixou ler os relatórios de vídeos/LIVEs: ${erroLista.replace(/^TikTok Shop:\s*/, "").slice(0, 200)}` };
    return r;
  });

  // Grava só o que a rodada tinha de resolver
  const porId = new Map(resultados.map((r) => [r.pedido, r]));
  for (const id of Array.from(alvo)) {
    const r = porId.get(id);
    if (!r) continue;
    let gravado = "";
    if (r.certeza !== "nenhuma" && r.criadores.length) {
      const txt = textoCriador(r.criadores, r.certeza === "certa");
      const atual = porPedido.get(id)!;
      const { error: erroGravar } = await admin
        .from("sales")
        .update({ affiliate_handle: txt, ...(r.certeza === "certa" && r.fonte && (!atual.origem || atual.origem === "afiliado") ? { sale_origin: r.fonte } : {}) })
        .eq("store_id", storeId)
        .eq("marketplace_id", MARKETPLACE_TT)
        .eq("order_number", id);
      if (erroGravar) ctx.relato.push(`✗ Não consegui gravar o criador do pedido ${id}: ${erroGravar.message}`);
      else gravado = txt;
    }
    resp.resultados.push({ ...r, gravado });
    if (r.certeza === "certa") resp.certos++;
    else if (r.certeza === "provavel") resp.provaveis++;
    else resp.semDado++;
    ctx.relato.push(`Pedido ${id}: ${r.certeza === "nenhuma" ? "criador não identificado" : `${r.certeza === "certa" ? "certo" : "provável"} ${r.criadores.map((h) => `@${h}`).join(" ou ")}${r.fonte ? ` (${r.fonte === "live" ? "LIVE" : "vídeo"})` : ""}`} — ${r.motivo}`);
  }
  if (Date.now() > ctx.prazo) resp.parou = "O tempo da rodada acabou antes de ler todos os relatórios.";
  return resp;
}

// Rodada para vários dias de uma loja (usada pela rotina diária): do mais recente para o mais antigo
export async function identificarPendentesTT(storeId: string, shopId: string, ac: Acesso, o: { dias: string[]; orcamentoMs: number }) {
  const inicio = Date.now();
  const soma = { dias: 0, certos: 0, provaveis: 0, semDado: 0 };
  for (const dia of o.dias) {
    const restante = o.orcamentoMs - (Date.now() - inicio);
    if (restante < 6_000) break;
    const r = await identificarCriadoresDoDia(storeId, shopId, ac, dia, { orcamentoMs: restante });
    soma.dias++;
    soma.certos += r.certos;
    soma.provaveis += r.provaveis;
    soma.semDado += r.semDado;
  }
  return soma;
}

