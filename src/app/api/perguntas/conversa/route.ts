import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken } from "@/lib/server/ml";
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import type { Balao } from "@/lib/perguntas-tipos";
import { baloesShopee, baloesTikTok, mensagensPosVendaML } from "@/lib/server/perguntas";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Mensagens de uma conversa de chat (Shopee, TikTok) ou de pós-venda (Mercado Livre)
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const bloqueio = exigirAba(user, ["perguntas", "pedidos"]);
  if (bloqueio) return bloqueio;
  const q = new URL(req.url).searchParams;
  const mp = q.get("mp");
  const conta = q.get("conta") ?? "";
  const id = q.get("id") ?? "";
  const para = q.get("para") ?? "";
  if (!mp || !conta || !id) return NextResponse.json({ error: "Dados incompletos" }, { status: 400 });
  try {
    let mensagens: Balao[] = [];
    if (mp === "mercado_livre") {
      const token = await getAccessToken(user.id, conta);
      if (!token) throw new Error("Conta do Mercado Livre sem acesso válido");
      mensagens = await mensagensPosVendaML(token, conta, id);
    } else if (mp === "shopee") {
      const token = await tokenShopee(user.id, conta);
      if (!token) throw new Error("Loja da Shopee sem acesso válido");
      const r = await shopeeGet<{ response?: { messages?: any[]; message_list?: any[] } }>(token, conta, "/api/v2/sellerchat/get_message", { conversation_id: id, page_size: 40 });
      mensagens = baloesShopee(r.response?.messages ?? r.response?.message_list ?? [], para);
    } else if (mp === "tiktok") {
      const t = await tokenTikTok(user.id, conta);
      if (!t) throw new Error("Loja do TikTok sem acesso válido");
      const todas: any[] = [];
      let pagina = "";
      for (let i = 0; i < 3; i++) {
        const r = await ttsRequest<{ messages?: any[]; next_page_token?: string }>("GET", `/customer_service/202309/conversations/${encodeURIComponent(id)}/messages`, t.token, { query: { page_size: 10, ...(pagina ? { page_token: pagina } : {}) }, shopCipher: t.cipher });
        todas.push(...(r.messages ?? []));
        if (!r.next_page_token) break;
        pagina = r.next_page_token;
      }
      mensagens = baloesTikTok(todas);
    } else {
      return NextResponse.json({ error: "Marketplace desconhecido" }, { status: 400 });
    }
    return NextResponse.json({ mensagens });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
