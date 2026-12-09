import type { Balao } from "@/lib/perguntas-tipos";
import { mlGet } from "@/lib/server/ml";

// Peças em comum entre a lista de conversas e a leitura de uma conversa.

export const iso = (x: unknown): string => {
  const n = Number(x);
  if (Number.isFinite(n) && n > 0) return new Date(n > 1e14 ? n / 1e6 : n > 1e11 ? n : n * 1000).toISOString();
  const d = new Date(String(x ?? ""));
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
};

export const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Texto que pode vir como string ou como { plain: "..." }
export const txt = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" ? String((v as Record<string, unknown>).plain ?? (v as Record<string, unknown>).text ?? (v as Record<string, unknown>).content ?? "") : "");

// Conteúdo que pode vir como texto JSON ou já como objeto
export function conteudo(v: unknown): Record<string, any> {
  if (typeof v === "string") {
    try {
      const j = JSON.parse(v);
      return j && typeof j === "object" ? j : { text: v };
    } catch {
      return { text: v };
    }
  }
  return v && typeof v === "object" ? (v as Record<string, any>) : {};
}

// Roda tarefas com no máximo `lim` ao mesmo tempo
export async function emLotes<T, R>(itens: T[], lim: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(lim, itens.length) }, async () => {
      while (i < itens.length) {
        const k = i++;
        out[k] = await fn(itens[k], k);
      }
    })
  );
  return out;
}

const ROTULO_SHOPEE: Record<string, string> = {
  image: "[imagem]",
  sticker: "[figurinha]",
  video: "[vídeo]",
  item: "[produto]",
  item_list: "[produtos]",
  order: "[pedido]",
  bundle: "[pacote]",
  voucher: "[cupom]",
  notification: "[aviso]",
  file: "[arquivo]",
};
const ROTULO_TIKTOK: Record<string, string> = {
  IMAGE: "[imagem]",
  VIDEO: "[vídeo]",
  PRODUCT_CARD: "[produto]",
  ORDER_CARD: "[pedido]",
  COUPON_CARD: "[cupom]",
  BUYER_ENTER_FROM_TRANSFER: "[comprador entrou na conversa]",
  SYSTEM: "[aviso do sistema]",
};

export function baloesML(msgs: any[], uid: string): Balao[] {
  return msgs
    .map((m, i) => ({
      id: String(m.id ?? i),
      de: String(m.from?.user_id) === uid ? ("vendedor" as const) : ("comprador" as const),
      texto: txt(m.text) || (Array.isArray(m.message_attachments) && m.message_attachments.length ? "[anexo]" : ""),
      data: iso(m.message_date?.created ?? m.message_date?.received ?? m.message_date),
    }))
    .sort((a, b) => (a.data < b.data ? -1 : 1));
}

export function baloesShopee(msgs: any[], comprador: string): Balao[] {
  return msgs
    .map((m, i) => {
      const c = conteudo(m.content);
      const tipo = String(m.message_type ?? "text");
      return {
        id: String(m.message_id ?? i),
        de: String(m.from_id) === comprador ? ("comprador" as const) : ("vendedor" as const),
        texto: tipo === "text" ? String(c.text ?? "") : ROTULO_SHOPEE[tipo] ?? `[${tipo}]`,
        data: iso(m.created_timestamp),
        midia: tipo === "image" ? (c.url ?? c.image_url ?? c.thumb_url ?? null) : null,
      };
    })
    .sort((a, b) => (a.data < b.data ? -1 : 1));
}

export function baloesTikTok(msgs: any[]): Balao[] {
  return msgs
    .map((m, i) => {
      const tipo = String(m.type ?? "TEXT").toUpperCase();
      const c = conteudo(m.content);
      const papel = String(m.sender?.role ?? "").toUpperCase();
      return {
        id: String(m.id ?? i),
        de: papel.includes("BUYER") ? ("comprador" as const) : papel.includes("SYSTEM") || papel.includes("ROBOT") || tipo === "SYSTEM" ? ("sistema" as const) : ("vendedor" as const),
        texto: tipo === "TEXT" ? String(c.content ?? c.text ?? "") : ROTULO_TIKTOK[tipo] ?? `[${tipo.toLowerCase()}]`,
        data: iso(m.create_time),
        midia: tipo === "IMAGE" ? (c.url ?? c.image_url ?? c.thumb_url ?? null) : null,
      };
    })
    .sort((a, b) => (a.data < b.data ? -1 : 1));
}

// Mensagens de pós-venda de um pacote. Não marca como lida (lê sem mexer no estado do comprador).
export async function mensagensPosVendaML(token: string, uid: string, pack: string): Promise<Balao[]> {
  const d = await mlGet<{ messages?: any[] }>(token, `/messages/packs/${encodeURIComponent(pack)}/sellers/${uid}?tag=post_sale&limit=50&mark_as_read=false`);
  return baloesML(d.messages ?? [], uid);
}

// Apelido dos compradores do Mercado Livre (a pergunta só traz o número)
export async function apelidosML(token: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unicos = Array.from(new Set(ids.filter(Boolean))).slice(0, 40);
  await emLotes(unicos, 8, async (id) => {
    const u = await mlGet<{ nickname?: string }>(token, `/users/${encodeURIComponent(id)}`).catch(() => null);
    if (u?.nickname) out.set(id, u.nickname);
  });
  return out;
}
