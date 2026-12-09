import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken, itensDoML, listConnections, mlGet } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import type { Conversa, Fonte } from "@/lib/perguntas-tipos";
import { apelidosML, baloesML, baloesShopee, baloesTikTok, conteudo, emLotes, iso, msgErro } from "@/lib/server/perguntas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Caixa de entrada única: perguntas, mensagens e avaliações dos três marketplaces, como conversas.

function estadoDoErro(m: string): Fonte["estado"] {
  if (/105005|permission|scope|sem permiss|no permission|forbidden|403|whitelist|error_auth|not.*allowed|access denied|invalid_scope|api.*not.*support/i.test(m)) return "sem_permissao";
  if (/not support|unsupported|market|region|404|not found|indispon/i.test(m)) return "indisponivel";
  return "erro";
}

type Ctx = { fontes: Fonte[]; itens: Conversa[]; incluirRespondidas: boolean };

async function fonte(ctx: Ctx, base: Omit<Fonte, "estado" | "qtd" | "detalhe">, fn: () => Promise<Conversa[]>) {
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
async function perguntasML(token: string, uid: string, nome: string, incluirRespondidas: boolean): Promise<Conversa[]> {
  const buscar = async (status: string, limite: number) => {
    const r = await mlGet<{ questions?: any[] }>(token, `/questions/search?seller_id=${uid}&status=${status}&api_version=4&sort_fields=date_created&sort_types=DESC&limit=${limite}`);
    return r.questions ?? [];
  };
  const lista = [...(await buscar("UNANSWERED", 50)), ...(incluirRespondidas ? await buscar("ANSWERED", 50).catch(() => []) : [])];
  const [itens, apelidos] = await Promise.all([
    itensDoML<{ id: string; title?: string; thumbnail?: string; permalink?: string }>(token, lista.map((q) => String(q.item_id))).catch(() => []),
    apelidosML(token, lista.map((q) => String(q.from?.id ?? ""))),
  ]);
  const porId = new Map(itens.map((i) => [String(i.id), i]));
  return lista.map((q) => {
    const it = porId.get(String(q.item_id));
    const resp = q.answer?.text ? String(q.answer.text) : null;
    const respondida = !!resp || q.status === "ANSWERED";
    const compradorId = String(q.from?.id ?? "");
    const dataPergunta = iso(q.date_created);
    const dataResposta = q.answer?.date_created ? iso(q.answer.date_created) : null;
    return {
      chave: `ml:${uid}:q:${q.id}`,
      mp: "mercado_livre" as const,
      conta: uid,
      contaNome: nome,
      canal: "pergunta" as const,
      id: String(q.id),
      titulo: apelidos.get(compradorId) ?? (compradorId ? `Comprador ${compradorId}` : "Comprador"),
      produto: it?.title ?? String(q.item_id),
      produtoId: String(q.item_id),
      imagem: it?.thumbnail ?? null,
      link: it?.permalink ?? null,
      data: dataResposta ?? dataPergunta,
      previa: resp ? `Você: ${resp}` : String(q.text ?? ""),
      naoLidas: respondida ? 0 : 1,
      pendente: !respondida,
      mensagens: [
        { id: `${q.id}-p`, de: "comprador" as const, texto: String(q.text ?? ""), data: dataPergunta },
        ...(resp ? [{ id: `${q.id}-r`, de: "vendedor" as const, texto: resp, data: dataResposta ?? dataPergunta }] : []),
      ],
      extra: { comprador: compradorId },
    };
  });
}

async function posVendaML(token: string, uid: string, nome: string): Promise<Conversa[]> {
  // Conversas de pós-venda com mensagem não lida (pacote = pedido)
  const r = await mlGet<{ results?: { resource?: string; count?: number }[] }>(token, `/messages/unread?role=seller&tag=post_sale`).catch(() => mlGet<{ results?: { resource?: string; count?: number }[] }>(token, `/messages/unread?role=seller`));
  const pacotes = new Map<string, number>();
  for (const x of r.results ?? []) {
    const rec = String(x.resource ?? "");
    const m = /packs\/(\d+)/.exec(rec) ?? /orders\/(\d+)/.exec(rec); // pedido sem pacote usa o número do pedido
    if (m) pacotes.set(m[1], Number(x.count ?? 0));
  }
  const ids = Array.from(pacotes.keys()).slice(0, 25);
  const brutas = await emLotes(ids, 5, async (pack) => {
    const d = await mlGet<{ messages?: any[] }>(token, `/messages/packs/${pack}/sellers/${uid}?tag=post_sale&limit=50&mark_as_read=false`).catch(() => null);
    const msgs = d?.messages ?? [];
    const baloes = baloesML(msgs, uid);
    if (!baloes.length) return null;
    const primeiraDoComprador = msgs.find((z) => String(z.from?.user_id) !== uid);
    const compradorId = String(primeiraDoComprador?.from?.user_id ?? msgs.find((z) => String(z.from?.user_id) === uid)?.to?.user_id ?? "");
    return { pack, baloes, compradorId };
  });
  const validas = brutas.filter((x): x is NonNullable<typeof x> => !!x);
  const apelidos = await apelidosML(token, validas.map((v) => v.compradorId));
  return validas.map(({ pack, baloes, compradorId }) => {
    const ultima = baloes[baloes.length - 1];
    const doComprador = ultima.de !== "vendedor";
    return {
      chave: `ml:${uid}:m:${pack}`,
      mp: "mercado_livre" as const,
      conta: uid,
      contaNome: nome,
      canal: "pos_venda" as const,
      id: pack,
      titulo: apelidos.get(compradorId) ?? (compradorId ? `Comprador ${compradorId}` : "Comprador"),
      produto: `Pedido ${pack}`,
      data: ultima.data,
      previa: `${doComprador ? "" : "Você: "}${ultima.texto}`,
      naoLidas: pacotes.get(pack) ?? 0,
      pendente: doComprador,
      mensagens: baloes,
      extra: { comprador: compradorId },
    };
  });
}

// ---------- Shopee ----------
async function avaliacoesShopee(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Conversa[]> {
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
      const nota = Number(c.rating_star ?? 0) || null;
      const texto = String(c.comment ?? "");
      const dataAval = iso(c.create_time);
      const dataResp = c.comment_reply?.create_time ? iso(c.comment_reply.create_time) : null;
      return {
        chave: `sp:${shop}:c:${c.comment_id}`,
        mp: "shopee" as const,
        conta: shop,
        contaNome: nome,
        canal: "avaliacao" as const,
        id: String(c.comment_id),
        titulo: String(c.buyer_username ?? "Comprador"),
        produtoId: itemId,
        produto: an?.nome || (itemId ? `Anúncio ${itemId}` : null),
        imagem: an?.imagem ?? null,
        link: itemId ? `https://shopee.com.br/product/${shop}/${itemId}` : null,
        data: dataResp ?? dataAval,
        previa: resp ? `Você: ${resp}` : texto || "Avaliação só com estrelas",
        naoLidas: 0,
        pendente: !resp,
        nota,
        mensagens: [
          { id: `${c.comment_id}-p`, de: "comprador" as const, texto, data: dataAval, nota },
          ...(resp ? [{ id: `${c.comment_id}-r`, de: "vendedor" as const, texto: resp, data: dataResp ?? dataAval }] : []),
        ],
        extra: { pedido: String(c.order_sn ?? "") },
      };
    })
    .filter((m) => incluirRespondidas || m.pendente);
}

async function chatShopee(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Conversa[]> {
  const token = await tokenShopee(loja, shop);
  if (!token) throw new Error("Loja sem acesso válido: conecte de novo");
  const r = await shopeeGet<{ response?: { conversations?: any[] } }>(token, shop, "/api/v2/sellerchat/get_conversation_list", { direction: "latest", type: "all", page_size: 30 });
  const lista = (r.response?.conversations ?? []).map((c) => {
    const naoLidas = Number(c.unread_count ?? 0);
    const cont = conteudo(c.latest_message_content);
    const tipo = String(c.latest_message_type ?? "text");
    const texto = tipo === "text" ? String(cont.text ?? "") : `[${tipo === "image" ? "imagem" : tipo === "sticker" ? "figurinha" : tipo === "item" ? "produto" : tipo === "order" ? "pedido" : tipo}]`;
    // Quem mandou a última mensagem: se o comprador, ele está esperando
    const doComprador = c.latest_message_from_id != null ? String(c.latest_message_from_id) === String(c.to_id) : naoLidas > 0;
    return {
      chave: `sp:${shop}:s:${c.conversation_id}`,
      mp: "shopee" as const,
      conta: shop,
      contaNome: nome,
      canal: "chat" as const,
      id: String(c.conversation_id),
      titulo: String(c.to_name ?? "Comprador"),
      avatar: c.to_avatar ? String(c.to_avatar) : null,
      data: iso(c.last_message_timestamp),
      previa: `${doComprador ? "" : "Você: "}${texto}`,
      naoLidas,
      pendente: doComprador,
      extra: { para: String(c.to_id ?? "") },
    } as Conversa;
  });
  return lista.filter((m) => incluirRespondidas || m.pendente);
}

// ---------- TikTok Shop ----------
async function chatTikTok(loja: string, shop: string, nome: string, incluirRespondidas: boolean): Promise<Conversa[]> {
  const t = await tokenTikTok(loja, shop);
  if (!t) throw new Error("Loja sem acesso válido: conecte de novo");
  const r = await ttsRequest<{ conversations?: any[] }>("GET", "/customer_service/202309/conversations", t.token, { query: { page_size: 20 }, shopCipher: t.cipher });
  const convs = (r.conversations ?? []).slice(0, 20);
  const feitas = await emLotes(convs, 5, async (c) => {
    // A lista pode já trazer a última mensagem; se não trouxer, busca
    let ultima: any = c.latest_message;
    if (!ultima) {
      const ms = await ttsRequest<{ messages?: any[] }>("GET", `/customer_service/202309/conversations/${c.id}/messages`, t.token, { query: { page_size: 10 }, shopCipher: t.cipher }).catch(() => ({ messages: [] as any[] }));
      ultima = (ms.messages ?? []).slice().sort((a, b) => Number(b.create_time) - Number(a.create_time))[0];
    }
    const bal = ultima ? baloesTikTok([ultima])[0] : null;
    const comprador = (c.participants ?? []).find((p: any) => String(p.role ?? "").toUpperCase() === "BUYER");
    const naoLidas = Number(c.unread_count ?? 0);
    const pendente = naoLidas > 0 || (bal ? bal.de === "comprador" : false);
    return {
      chave: `tt:${shop}:c:${c.id}`,
      mp: "tiktok" as const,
      conta: shop,
      contaNome: nome,
      canal: "chat" as const,
      id: String(c.id),
      titulo: String(comprador?.nickname ?? "Comprador"),
      avatar: comprador?.avatar ?? comprador?.avatar_url ?? null,
      data: iso(ultima?.create_time ?? c.create_time),
      previa: bal ? `${bal.de === "vendedor" ? "Você: " : ""}${bal.texto}` : "",
      naoLidas,
      pendente,
    } as Conversa;
  });
  return feitas.filter((m) => incluirRespondidas || m.pendente);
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
          fonte(ctx, { ...base, chave: "pos_venda", nome: "Mensagens pós-venda", rota: "GET /messages/unread (só conversas com mensagem não lida) + /messages/packs/{pack}/sellers/{id}" }, () => posVendaML(token, uid, nome)),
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
  return NextResponse.json({ conversas: ctx.itens, fontes: ctx.fontes });
}
