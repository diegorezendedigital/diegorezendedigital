import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { listConnections } from "@/lib/server/ml";
import { sondarMl } from "@/lib/server/ads-ml";
import { sondarShopee } from "@/lib/server/ads-shopee";
import { credenciaisAds, sondarContaAds } from "@/lib/server/tiktok-ads";
import { montarConexao, type ConexaoAds, type SondaAds } from "@/lib/ads-conexoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Testa, conta por conta, se o sistema consegue ler os anúncios de cada marketplace (só leitura, sem tokens na resposta)
// e devolve o estado e o que o cliente precisa fazer.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;

  const admin = supabaseAdmin();
  const [ml, sp, tt] = await Promise.all([
    listConnections(user.id).catch(() => []),
    admin.from("shopee_connections").select("shop_id, shop_name, store_name").eq("store_id", user.id).order("connected_at"),
    admin.from("tiktok_ads_conexoes").select("advertiser_id, advertiser_name").eq("store_id", user.id).order("connected_at"),
  ]);

  const seguro = (p: Promise<SondaAds>): Promise<SondaAds> => p.catch((e) => ({ estado: "erro" as const, tecnico: [`ERRO no teste → ${e instanceof Error ? e.message : String(e)}`] }));
  const tarefas: Promise<ConexaoAds>[] = [];

  // Mercado Livre
  if (!ml.length) tarefas.push(Promise.resolve(montarConexao("ml", "", "Mercado Livre", { estado: "nao_conectado", tecnico: ["Nenhuma conta do Mercado Livre conectada"] })));
  for (const c of ml) {
    const nome = c.store_name || c.nickname || c.ml_user_id;
    tarefas.push(seguro(sondarMl(user.id, c.ml_user_id)).then((s) => montarConexao("ml", c.ml_user_id, nome, s)));
  }

  // Shopee
  const lojas = (sp.data ?? []) as { shop_id: string | number; shop_name: string | null; store_name: string | null }[];
  if (!lojas.length) tarefas.push(Promise.resolve(montarConexao("shopee", "", "Shopee", { estado: "nao_conectado", tecnico: ["Nenhuma loja da Shopee conectada"] })));
  for (const c of lojas) {
    const id = String(c.shop_id);
    tarefas.push(seguro(sondarShopee(user.id, id)).then((s) => montarConexao("shopee", id, c.store_name || c.shop_name || id, s)));
  }

  // TikTok (API de Marketing: app e autorização próprios)
  if (!credenciaisAds()) {
    tarefas.push(
      Promise.resolve(
        montarConexao("tiktok", "", "TikTok Shop", {
          estado: "indisponivel",
          tecnico: ["App da API de Marketing da TikTok não configurado no servidor (TIKTOK_ADS_APP_ID e TIKTOK_ADS_APP_SECRET)"],
        })
      )
    );
  } else if (tt.error) {
    const faltaTabela = /tiktok_ads_conexoes|schema cache|does not exist/i.test(tt.error.message);
    tarefas.push(
      Promise.resolve(
        montarConexao("tiktok", "", "TikTok Shop", {
          estado: faltaTabela ? "indisponivel" : "erro",
          tecnico: [faltaTabela ? "Tabela tiktok_ads_conexoes não existe no banco (rodar o SQL do ADS da TikTok)" : `Erro ao ler as contas de anúncios: ${tt.error.message}`],
        })
      )
    );
  } else {
    const contas = (tt.data ?? []) as { advertiser_id: string; advertiser_name: string | null }[];
    if (!contas.length) tarefas.push(Promise.resolve(montarConexao("tiktok", "", "TikTok Shop", { estado: "nao_conectado", tecnico: ["Nenhuma conta de anúncios da TikTok conectada"] })));
    for (const c of contas) {
      tarefas.push(seguro(sondarContaAds(user.id, c.advertiser_id)).then((s) => montarConexao("tiktok", c.advertiser_id, c.advertiser_name || c.advertiser_id, s)));
    }
  }

  const conexoes = await Promise.all(tarefas);
  return NextResponse.json({ conexoes, geradoEm: new Date().toISOString() });
}
