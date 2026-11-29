import { apiFetch } from "@/lib/supabase/client";
import type { ContaML } from "@/lib/types";

type SyncResp = { processed: number; imported: number; listings_created: number; total: number; next_offset: number; has_more: boolean };

// Importa/reprocessa as vendas de todas as contas, página por página. Vendas que já têm custo gravado não mudam de custo.
// onProgresso recebe o texto e a fração do total (0 a 1), para a barra de progresso.
export type MpSync = "mercado_livre" | "shopee" | "tiktok_shop";
export type ResultadoSync = { vendas: number; anuncios: number; contas: number; lojas: { nome: string; mp: MpSync; vendas: number }[]; avisos: string[] };

export async function sincronizarVendas(dias: number, onProgresso: (texto: string, fracao?: number) => void, lojaIds: string[] = []): Promise<ResultadoSync> {
  const todas = await apiFetch<{ accounts: ContaML[] }>("/api/ml/accounts");
  const sh = await apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/shopee/accounts").catch(() => ({ accounts: [] }));
  const lojasSh = (sh.accounts ?? []).filter((x) => !lojaIds.length || lojaIds.includes(String(x.shop_id)));
  const tt = await apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/tiktok/accounts").catch(() => ({ accounts: [] }));
  const lojasTt = (tt.accounts ?? []).filter((x) => !lojaIds.length || lojaIds.includes(String(x.shop_id)));
  // lojaIds vazio = todas as lojas; senão só as escolhidas (Mercado Livre, Shopee ou TikTok Shop)
  const accounts = lojaIds.length ? todas.accounts.filter((c) => lojaIds.includes(String(c.ml_user_id))) : todas.accounts;
  let vendas = 0;
  let anuncios = 0;
  const lojas: ResultadoSync["lojas"] = [];
  const avisos: string[] = [];
  const totalLojas = Math.max(accounts.length + lojasSh.length + lojasTt.length, 1);
  let feitas = 0;
  const fracao = (parcial: number) => Math.min(1, (feitas + Math.min(Math.max(parcial, 0), 1)) / totalLojas);
  onProgresso("Começando…", 0);
  for (const c of accounts) {
    let offset = 0;
    const nome = c.store_name || c.nickname || c.ml_user_id;
    const daLoja = { nome: String(nome), mp: "mercado_livre" as const, vendas: 0 };
    lojas.push(daLoja);
    for (;;) {
      const r = await apiFetch<SyncResp>("/api/ml/sync", {
        method: "POST",
        body: JSON.stringify({ days: dias, offset, ml_user_id: c.ml_user_id }),
      });
      vendas += r.imported;
      daLoja.vendas += r.imported;
      anuncios += r.listings_created;
      offset = r.next_offset;
      onProgresso(`${nome}: ${Math.min(offset, r.total)} de ${r.total} pedidos…`, fracao(r.total ? offset / r.total : 1));
      if (!r.has_more) break;
    }
    feitas++;
  }
  // Lojas da Shopee: pedidos em janelas de 15 dias (limite da Shopee)
  let lojasShopee = 0;
  try {
    for (const c of lojasSh) {
      lojasShopee++;
      const nome = c.store_name || c.shop_name || c.shop_id;
      const daLoja = { nome: String(nome), mp: "shopee" as const, vendas: 0 };
      lojas.push(daLoja);
      let janela = 0;
      let cursor = "";
      for (;;) {
        const r = await apiFetch<{ imported: number; listings_created: number; janela: number; cursor: string; total_janelas: number; has_more: boolean }>("/api/shopee/sync", {
          method: "POST",
          body: JSON.stringify({ days: dias, shop_id: c.shop_id, janela, cursor }),
        });
        vendas += r.imported;
        daLoja.vendas += r.imported;
        anuncios += r.listings_created;
        janela = r.janela;
        cursor = r.cursor;
        onProgresso(`${nome} (Shopee): período ${Math.min(r.janela + 1, r.total_janelas)} de ${r.total_janelas}…`, fracao(r.total_janelas ? Math.min(r.janela, r.total_janelas) / r.total_janelas : 1));
        if (!r.has_more) break;
      }
      feitas++;
    }
  } catch (e) {
    if (lojasShopee > 0) throw e;
    /* sem lojas da Shopee conectadas */
  }
  // Lojas da TikTok Shop: só leitura, 50 pedidos por vez. Uma falha da TikTok não derruba as outras lojas: vira aviso.
  for (const c of lojasTt) {
    const nome = c.store_name || c.shop_name || c.shop_id;
    const daLoja = { nome: String(nome), mp: "tiktok_shop" as const, vendas: 0 };
    lojas.push(daLoja);
    try {
      let de = 0;
      let cursor = "";
      let vistos = 0;
      for (;;) {
        const r = await apiFetch<{ imported: number; listings_created: number; listados: number; de: number; cursor: string; total: number; has_more: boolean }>("/api/tiktok/sync", {
          method: "POST",
          body: JSON.stringify({ days: dias, shop_id: c.shop_id, de, cursor }),
        });
        vendas += r.imported;
        daLoja.vendas += r.imported;
        anuncios += r.listings_created;
        de = r.de;
        cursor = r.cursor;
        vistos += r.listados;
        onProgresso(`${nome} (TikTok Shop): ${Math.min(vistos, r.total)} de ${r.total} pedidos…`, fracao(r.total ? vistos / r.total : 1));
        if (!r.has_more) break;
      }
    } catch (e) {
      avisos.push(`${nome} (TikTok Shop): ${e instanceof Error ? e.message : "não foi possível importar os pedidos"}`);
    }
    feitas++;
  }
  return { vendas, anuncios, contas: accounts.length + lojasShopee + lojasTt.length, lojas, avisos };
}
