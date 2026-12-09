import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { getAccessToken, mlGet, mlPost } from "@/lib/server/ml";
import { shopeePost, tokenShopee } from "@/lib/server/shopee";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Envia a resposta no marketplace de origem.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const bloqueio = exigirAba(user, ["perguntas", "pedidos"]);
  if (bloqueio) return bloqueio;
  const b = (await req.json().catch(() => ({}))) as { mp?: string; conta?: string; canal?: string; id?: string; texto?: string; extra?: Record<string, string> };
  const texto = String(b.texto ?? "").trim();
  if (!b.mp || !b.conta || !b.canal || !b.id) return NextResponse.json({ error: "Dados incompletos" }, { status: 400 });
  if (!texto) return NextResponse.json({ error: "Escreva a resposta" }, { status: 400 });
  try {
    if (b.mp === "mercado_livre") {
      const token = await getAccessToken(user.id, b.conta);
      if (!token) throw new Error("Conta do Mercado Livre sem acesso válido");
      if (b.canal === "pergunta") {
        if (texto.length > 2000) throw new Error("A resposta do Mercado Livre aceita até 2000 caracteres");
        await mlPost(token, "/answers", { question_id: Number(b.id), text: texto });
      } else {
        if (texto.length > 350) throw new Error("Mensagem pós-venda aceita até 350 caracteres");
        const comprador = b.extra?.comprador;
        if (!comprador) throw new Error("Não achei o comprador desta conversa");
        await mlPost(token, `/messages/packs/${encodeURIComponent(b.id)}/sellers/${b.conta}?tag=post_sale`, { from: { user_id: b.conta }, to: { user_id: comprador }, text: texto });
        // Ler a conversa marca como lida no Mercado Livre; assim ela sai da lista de não lidas depois da resposta
        await mlGet(token, `/messages/packs/${encodeURIComponent(b.id)}/sellers/${b.conta}?tag=post_sale&limit=1`).catch(() => null);
      }
    } else if (b.mp === "shopee") {
      const token = await tokenShopee(user.id, b.conta);
      if (!token) throw new Error("Loja da Shopee sem acesso válido");
      if (b.canal === "avaliacao") {
        if (texto.length > 500) throw new Error("A resposta da Shopee aceita até 500 caracteres");
        const r = await shopeePost<{ response?: { result_list?: { fail_error?: string; fail_message?: string }[] } }>(token, b.conta, "/api/v2/product/reply_comment", { comment_list: [{ comment_id: Number(b.id), comment: texto }] });
        const falha = r.response?.result_list?.find((x) => x.fail_error);
        if (falha) throw new Error(`Shopee: ${falha.fail_message || falha.fail_error}`);
      } else {
        const para = b.extra?.para;
        if (!para) throw new Error("Não achei o comprador desta conversa");
        await shopeePost(token, b.conta, "/api/v2/sellerchat/send_message", { to_id: Number(para), message_type: "text", content: { text: texto } });
      }
    } else if (b.mp === "tiktok") {
      const t = await tokenTikTok(user.id, b.conta);
      if (!t) throw new Error("Loja do TikTok sem acesso válido");
      await ttsRequest("POST", `/customer_service/202309/conversations/${encodeURIComponent(b.id)}/messages`, t.token, { body: { type: "TEXT", content: JSON.stringify({ content: texto }) }, shopCipher: t.cipher });
    } else {
      return NextResponse.json({ error: "Marketplace desconhecido" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
