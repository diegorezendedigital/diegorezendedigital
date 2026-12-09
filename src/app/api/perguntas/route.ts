import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken, itensDoML, listConnections, mlGet } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Caixa de entrada única: perguntas, mensagens e avaliações dos três marketplaces.
export type Canal = "pergunta" | "pos_venda" | "avaliacao" | "chat";
export type Mensagem = {
  chave: string;
  mp: "mercado_livre" | "shopee" | "tiktok";
  conta: string;
  contaNome: string;
  canal: Canal;
  id: string;
  data: string; // ISO
  autor: string;
  texto: string;
  produto?: string | null;
  produtoId?: string | null;
  imagem?: string | null;
  link?: string | null;
  respondida: boolean;
  resposta?: string | null;
  respostaData?: string | null;
  nota?: number | null;
  naoLidas?: number;
  extra?: Record<string, string>;
};
export type Fonte = { mp: Mensagem["mp"]; conta: string; contaNome: string; chave: string; nome: string; rota: string; estado: "ok" | "sem_permissao" | "indisponivel" | "erro"; qtd: number; detalhe?: string };

const iso = (x: unknown) => {
  const n = Number(x);
  if (Number.isFinite(n) && n > 0) return new Date(n > 1e14 ? n / 1e6 : n > 1e11 ? n : n * 1000).toISOString();
  const d = new Date(String(x ?? ""));
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
};
const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));
function estadoDoErro(m: string): Fonte["estado"] {
  if (/105005|permission|scope|sem permiss|no permission|forbidden|403|whitelist|error_auth|not.*allowed|access denied|invalid_scope|api.*not.*support/i.test(m)) return "sem_permissao";
  if (/not support|unsupported|market|region|404|not found|indispon/i.test(m)) return "indisponivel";
  return "erro";
}

type Ctx = { fontes: Fonte[]; itens: Mensagem[]; incluirRespondidas: boolean };

async function fonte(ctx: Ctx, base: Omit<Fonte, "estado" | "qtd" | "detalhe">, fn: () => Promise<Mensagem[]>) {
  try {
    const r = await fn();
    ctx.itens.push(...r);
    ctx.fontes.push({ ...base, estado: "ok", qtd: r.length });
  } catch (e) {
    const m = msgErro(e);
    ctx.fontes.push({ ...base, estado: estadoDoErro(m), qtd: 0, detalhe: m.slice(0, 240) });
  }
}

// ---------- Mercado Livre ----------
async function perguntasML(token: string, uid: string, nome: string, incluirRespondidas: boolean): Promise<Mensagem[]> {
  const buscar = async (status: string, limite: number) => {
    const r = await mlGet<{ questions?: any[] }>(token, `/questions/search?seller_id=${uid}&status=${status}&api_version=4&sort_fields=date_created&sort_types=DESC&limit=${limite}`);
    return r.questions ?? [];
  };
  const lista = [...(await buscar("UNANSWERED", 50)), ...(incluirRespondidas ? await buscar("ANSWERED", 30).catch(() => []) : [])];
  const itens = await itensDoML<{ id: string; title?: string; thumbnail?: string; permalink?: string }>(token, lista.map((q) => String(q.item_id))).catch(() => []);
  const porId = new Map(itens.map((i) => [String(i.id), i]));
  return lista.map((q) => {
    const it = porId.get(String(q.item_id));
    const resp = q.answer?.text ? String(q.answer.text) : null;
    return {
      chave: `ml:${uid}:q:${q.id}`,
      mp: "mercado_livre" as const,
      conta: uid,
      contaNome: nome,
      canal: "pergunta" as const,
      id: String(q.id),
      data: iso(q.date_created),
      autor: q.from?.id ? `Comprador ${q.from.id}` : "Comprador",
      texto: String(q.text ?? ""),
      produto: it?.title ?? String(q.item_id),
      produtoId: String(q.item_id),
      imagem: it?.thumbnail ?? null,
      link: it?.permalink ?? null,
      respondida: !!resp || q.status === "ANSWERED",
      resposta: resp,
      respostaData: q.answer?.date_created ? iso(q.answer.date_created) : null,
    };
  });
}

async function posVendaML(token: string, uid: string, nome: string): Promise<Mensagem[]> {
  // Conversas de pós-venda com mensagem não lida (pacote = pedido)
  const r = await mlGet<{ results?: { resource?: string; count?: number }[] }>(token, `/messages/unread?role=seller&tag=post_sale`).catch(async () => mlGet<{ results?: { resource?: string; count?: number }[] }>(token, `/messages/unread?role=seller`));
  const out: Mensagem[] = [];
  for (const x of (r.results ?? []).slice(0, 25)) {
    const m = /packs\/(\d+)/.exec(String(x.resource ?? ""));
    if (!m) continue;
    const pack = m[1];
    const conv = await mlGet<{ messages?: any[] }>(token, `/messages/packs/${pack}/sellers/${uid}?tag=post_sale&limit=20`).catch(() => null);
    const msgs = (conv?.messages ?? []).slice().sort((a, b) => (new Date(a.message_date?.created ?? 0).getTime() - new Date(b.message_date?.created ?? 0).getTime()));
    const ultima = msgs[msgs.length - 1];
    if (!ultima) continue;
    const doComprador = String(ultima.from?.user_id) !== uid;
    out.push({
      chave: `ml:${uid}:m:${pack}`,
      mp: "mercado_livre",
      conta: uid,
      contaNome: nome,
      canal: "pos_venda",
      id: pack,
      data: iso(ultima.message_date?.created ?? ultima.message_date?.received),
      autor: doComprador ? `Comprador ${ultima.from?.user_id ?? ""}`.trim() : "Você",
      texto: String(ultima.text ?? ultima.text_plain ?? ""),
      produto: `Pedido/pacote ${pack}`,
      respondida: !doComprador,
      naoLidas: Number(x.count ?? 0),
      extra: { pack, comprador: String(msgs.find((z) => String(z.from?.user_id) !== uid)?.from?.user_id ?? ultima.to?.user_id ?? "") },
    });
  }
  return out;
}

// ---------- Shopee ----------
async function avaliacoesShopee(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Mensagem[]> {
  const token = await tokenShopee(loja, shop);
  if (!token) throw new Error("Loja sem acesso válido: conecte de novo");
  // Até 4 páginas de 50 avaliações (as mais recentes primeiro)
  const lista: any[] = [];
  let cursor = "";
  for (let pagina = 0; pagina < 4; pagina++) {
    const r = await shopeeGet<{ response?: { item_comment_list?: any[]; more?: boolean; next_cursor?: string } }>(token, shop, "/api/v2/product/get_comment", { cursor, page_size: 50 });
    lista.push(...(r.response?.item_comment_list ?? []));
    if (!r.response?.more || !r.response?.next_cursor) break;
    cursor = String(r.response.next_cursor);
  }
  // Nome e foto dos anúncios (a avaliação só traz o número)
  const ids = Array.from(new Set(lista.map((c) => String(c.item_id ?? "")).filter(Boolean)));
  const anuncios = new Map<string, { nome: string; imagem: string | null }>();
  for (let i = 0; i < ids.length; i += 50) {
    const r = await shopeeGet<{ response?: { item_list?: any[] } }>(token, shop, "/api/v2/product/get_item_base_info", { item_id_list: ids.slice(i, i + 50).join(",") }).catch(() => null);
    for (const it of r?.response?.item_list ?? []) anuncios.set(String(it.item_id), { nome: String(it.item_name ?? ""), imagem: it.image?.image_url_list?.[0] ?? null });
  }
  return lista
    .map((c) => {
      const resp = c.comment_reply?.reply ? String(c.comment_reply.reply) : null;
      const itemId = c.item_id ? String(c.item_id) : null;
      const an = itemId ? anuncios.get(itemId) : undefined;
      return {
        chave: `sp:${shop}:c:${c.comment_id}`,
        mp: "shopee" as const,
        conta: shop,
        contaNome: nome,
        canal: "avaliacao" as const,
        id: String(c.comment_id),
        data: iso(c.create_time),
        autor: String(c.buyer_username ?? "Comprador"),
        texto: String(c.comment ?? ""),
        produtoId: itemId,
        produto: an?.nome || (itemId ? `Anúncio ${itemId}` : null),
        imagem: an?.imagem ?? null,
        link: itemId ? `https://shopee.com.br/product/${shop}/${itemId}` : null,
        nota: Number(c.rating_star ?? 0) || null,
        respondida: !!resp,
        resposta: resp,
        respostaData: c.comment_reply?.create_time ? iso(c.comment_reply.create_time) : null,
        extra: { pedido: String(c.order_sn ?? "") },
      };
    })
    .filter((m) => incluirRespondidas || !m.respondida);
}

async function chatShopee(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Mensagem[]> {
  const token = await tokenShopee(loja, shop);
  if (!token) throw new Error("Loja sem acesso válido: conecte de novo");
  const r = await shopeeGet<{ response?: { conversations?: any[] } }>(token, shop, "/api/v2/sellerchat/get_conversation_list", { direction: "latest", type: "all", page_size: 25 });
  const conv = r.response?.conversations ?? [];
  const lista = conv.map((c) => {
    const naoLidas = Number(c.unread_count ?? 0);
    let texto = "";
    try {
      const j = typeof c.latest_message_content === "string" ? JSON.parse(c.latest_message_content) : c.latest_message_content;
      texto = String(j?.text ?? "");
    } catch {
      texto = String(c.latest_message_content ?? "");
    }
    if (!texto) texto = `[${c.latest_message_type ?? "mensagem"}]`;
    const doComprador = String(c.latest_message_from_id ?? c.to_id) !== shop;
    return {
      chave: `sp:${shop}:s:${c.conversation_id}`,
      mp: "shopee" as const,
      conta: shop,
      contaNome: nome,
      canal: "chat" as const,
      id: String(c.conversation_id),
      data: iso(c.last_message_timestamp),
      autor: String(c.to_name ?? "Comprador"),
      texto,
      respondida: naoLidas === 0 && !doComprador ? true : naoLidas === 0,
      naoLidas,
      extra: { para: String(c.to_id ?? "") },
    } as Mensagem;
  });
  return lista.filter((m) => incluirRespondidas || !m.respondida);
}

// ---------- TikTok Shop ----------
async function chatTikTok(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Mensagem[]> {
  const t = await tokenTikTok(loja, shop);
  if (!t) throw new Error("Loja sem acesso válido: conecte de novo");
  const r = await ttsRequest<{ conversations?: any[] }>("GET", "/customer_service/202309/conversations", t.token, { query: { page_size: 20 }, shopCipher: t.cipher });
  const out: Mensagem[] = [];
  for (const c of (r.conversations ?? []).slice(0, 20)) {
    const ms = await ttsRequest<{ messages?: any[] }>("GET", `/customer_service/202309/conversations/${c.id}/messages`, t.token, { query: { page_size: 10, sort_order: "DESC", sort_field: "create_time" }, shopCipher: t.cipher }).catch(() => ({ messages: [] as any[] }));
    const ultima = (ms.messages ?? [])[0];
    let texto = "";
    try {
      const j = typeof ultima?.content === "string" ? JSON.parse(ultima.content) : ultima?.content;
      texto = String(j?.content ?? j?.text ?? "");
    } catch {
      texto = String(ultima?.content ?? "");
    }
    if (!texto) texto = `[${ultima?.type ?? "mensagem"}]`;
    const doVendedor = String(ultima?.sender?.role ?? "").toUpperCase().includes("SHOP") || String(ultima?.sender?.role ?? "").toUpperCase().includes("SELLER");
    const comprador = (c.participants ?? []).find((p: any) => String(p.role ?? "").toUpperCase() === "BUYER");
    const naoLidas = Number(c.unread_count ?? 0);
    const respondida = doVendedor && naoLidas === 0;
    if (!incluirRespondidas && respondida) continue;
    out.push({
      chave: `tt:${shop}:c:${c.id}`,
      mp: "tiktok",
      conta: shop,
      contaNome: nome,
      canal: "chat",
      id: String(c.id),
      data: iso(ultima?.create_time ?? c.create_time),
      autor: String(comprador?.nickname ?? "Comprador"),
      texto,
      respondida,
      naoLidas,
    });
  }
  return out;
}

export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const bloqueio = exigirAba(user, ["perguntas", "pedidos"]);
  if (bloqueio) return bloqueio;
  const incluirRespondidas = new URL(req.url).searchParams.get("respondidas") === "1";
  const admin = supabaseAdmin();
  const ctx: Ctx = { fontes: [], itens: [], incluirRespondidas };

  const contasML = await listConnections(user.id).catch(() => []);
  const [{ data: sp }, { data: tt }] = await Promise.all([
    admin.from("shopee_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id),
    admin.from("tiktok_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id),
  ]);

  const tarefas: Promise<void>[] = [];
  for (const c of contasML) {
    const nome = String(c.store_name || c.nickname || c.ml_user_id);
    const uid = String(c.ml_user_id);
    tarefas.push(
      (async () => {
        const token = await getAccessToken(user.id, uid).catch(() => null);
        const base = { mp: "mercado_livre" as const, conta: uid, contaNome: nome };
        if (!token) {
          ctx.fontes.push({ ...base, chave: "perguntas", nome: "Perguntas de anúncios", rota: "GET /questions/search", estado: "erro", qtd: 0, detalhe: "Conta sem acesso válido: conecte de novo" });
          return;
        }
        await Promise.all([
          fonte(ctx, { ...base, chave: "perguntas", nome: "Perguntas de anúncios", rota: "GET /questions/search (status UNANSWERED/ANSWERED)" }, () => perguntasML(token, uid, nome, incluirRespondidas)),
          fonte(ctx, { ...base, chave: "pos_venda", nome: "Mensagens pós-venda", rota: "GET /messages/unread + /messages/packs/{pack}/sellers/{id}" }, () => posVendaML(token, uid, nome)),
        ]);
      })()
    );
  }
  for (const l of sp ?? []) {
    const shop = String(l.shop_id);
    const nome = String(l.store_name || l.shop_name || shop);
    const base = { mp: "shopee" as const, conta: shop, contaNome: nome };
    tarefas.push(
      fonte(ctx, { ...base, chave: "avaliacoes", nome: "Avaliações dos compradores", rota: "GET /api/v2/product/get_comment" }, () => avaliacoesShopee(user.id, shop, nome, incluirRespondidas)),
      fonte(ctx, { ...base, chave: "chat", nome: "Chat com compradores", rota: "GET /api/v2/sellerchat/get_conversation_list" }, () => chatShopee(user.id, shop, nome, incluirRespondidas))
    );
  }
  for (const l of tt ?? []) {
    const shop = String(l.shop_id);
    const nome = String(l.store_name || l.shop_name || shop);
    tarefas.push(fonte(ctx, { mp: "tiktok", conta: shop, contaNome: nome, chave: "chat", nome: "Mensagens (atendimento)", rota: "GET /customer_service/202309/conversations" }, () => chatTikTok(user.id, shop, nome, incluirRespondidas)));
  }
  await Promise.all(tarefas);

  ctx.itens.sort((a, b) => (a.data < b.data ? 1 : -1));
  return NextResponse.json({ itens: ctx.itens, fontes: ctx.fontes });
}
