import { NextResponse } from "next/server";
import { supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Quais funções da API da TikTok Shop estão liberadas para cada loja conectada.
// Cada teste é uma consulta pequena, só de leitura (nada é criado nem alterado na loja).
type Teste = { chave: string; nome: string; usado: string; rodar: (t: string, c: string | null) => Promise<unknown> };

const dia = (t: number) => new Date(t).toISOString().slice(0, 10);

const TESTES: Teste[] = [
  {
    chave: "pedidos",
    nome: "Pedidos",
    usado: "Importar vendas, status e cancelamentos",
    rodar: (t, c) => ttsRequest("POST", "/order/202309/orders/search", t, { query: { page_size: 1 }, body: {}, shopCipher: c }),
  },
  {
    chave: "produtos",
    nome: "Produtos",
    usado: "Ler anúncios, SKUs, preços e status",
    rodar: (t, c) => ttsRequest("POST", "/product/202309/products/search", t, { query: { page_size: 1 }, body: { status: "ACTIVATE" }, shopCipher: c }),
  },
  {
    chave: "promocoes",
    nome: "Promoções",
    usado: "Ler e criar ofertas relâmpago e descontos",
    rodar: (t, c) => ttsRequest("POST", "/promotion/202309/activities/search", t, { body: { page_size: 1 }, shopCipher: c }),
  },
  {
    chave: "financeiro",
    nome: "Financeiro",
    usado: "Taxas, comissão do afiliado e repasse de cada pedido",
    rodar: (t, c) => {
      const agora = Math.floor(Date.now() / 1000);
      return ttsRequest("GET", "/finance/202507/orders/unsettled", t, { query: { page_size: 1, sort_field: "order_create_time", sort_order: "ASC", search_time_ge: agora - 86400, search_time_lt: agora }, shopCipher: c });
    },
  },
  {
    chave: "afiliados",
    nome: "Afiliados",
    usado: "Pedidos e ofertas de afiliado / LIVE",
    rodar: (t, c) => ttsRequest("POST", "/affiliate_seller/202410/orders/search", t, { query: { page_size: 1 }, body: { page_size: 1 }, shopCipher: c }),
  },
  {
    chave: "desempenho",
    nome: "Desempenho da loja",
    usado: "Vendas, visitas e conversão da loja",
    rodar: (t, c) => {
      const agora = Date.now();
      return ttsRequest("GET", "/analytics/202405/shop/performance", t, { query: { start_date_ge: dia(agora - 7 * 86400000), end_date_lt: dia(agora + 86400000), granularity: "ALL", currency: "LOCAL" }, shopCipher: c });
    },
  },
  {
    chave: "saude",
    nome: "Saúde da conta",
    usado: "Nota de desempenho e métricas da loja (Account Health)",
    rodar: async (t, c) => {
      const rotas = ["/analytics/202606/shop/sps/overview", "/analytics/202606/sps/overview", "/analytics/202606/shop_sps/overview", "/account_health/202606/overview"];
      let ultimo = "";
      for (const r of rotas) {
        try {
          return await ttsRequest("GET", r, t, { query: {}, shopCipher: c });
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          if (/105005|scope|access denied/i.test(m)) throw e; // sem permissão: não adianta tentar outros caminhos
          ultimo = m;
        }
      }
      throw new Error(`A TikTok não respondeu nos endereços testados (${ultimo})`);
    },
  },
];

export type ResultadoPermissao = { chave: string; nome: string; usado: string; estado: "ok" | "sem_permissao" | "erro"; detalhe?: string };

export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const { data } = await supabaseAdmin().from("tiktok_connections").select("shop_id").eq("store_id", user.id);
  const lojas: { shop_id: string; erro?: string; funcoes?: ResultadoPermissao[] }[] = [];
  for (const c of data ?? []) {
    const shop_id = c.shop_id as string;
    const ac = await tokenTikTok(user.id, shop_id).catch(() => null);
    if (!ac) {
      lojas.push({ shop_id, erro: "Sem acesso: reconecte a loja" });
      continue;
    }
    const funcoes = await Promise.all(
      TESTES.map(async (t): Promise<ResultadoPermissao> => {
        const base = { chave: t.chave, nome: t.nome, usado: t.usado };
        try {
          await t.rodar(ac.token, ac.cipher);
          return { ...base, estado: "ok" };
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          const semPermissao = /105005|scope|permission|not authorized|no access|unauthor/i.test(m);
          return { ...base, estado: semPermissao ? "sem_permissao" : "erro", detalhe: m.replace(/^TikTok Shop:\s*/, "").slice(0, 200) };
        }
      })
    );
    lojas.push({ shop_id, funcoes });
  }
  return NextResponse.json({ lojas });
}
