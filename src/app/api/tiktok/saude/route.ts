import { NextResponse } from "next/server";
import { supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Bruto = Record<string, unknown>;

// Saúde de cada loja TikTok Shop. A API pública não traz a nota nem os pontos de penalidade do Seller Center; o que ela entrega
// e dá sinal de penalidade é a situação dos produtos (reprovados, congelados e desativados pela própria TikTok).
// Também tenta os endereços da nota de desempenho (SPS) e devolve a resposta/erro de cada um, para a tela mostrar o que veio.
const STATUS = { ativos: "ACTIVATE", reprovados: "FAILED", congelados: "FREEZE", desativados_tiktok: "PLATFORM_DEACTIVATED", em_analise: "PENDING" } as const;

// Endereços possíveis da nota de desempenho (SPS) e da saúde da conta: a TikTok não publica o caminho de forma que dê para ler daqui,
// então o painel testa os candidatos e mostra qual responde. Quem responder com dados passa a alimentar a nota.
const CANDIDATOS_SPS = [
  "/analytics/202606/shop/sps/overview",
  "/analytics/202606/sps/overview",
  "/analytics/202606/shop_sps/overview",
  "/analytics/202606/shop/sps_overview",
  "/analytics/202606/shop/sps",
  "/analytics/202606/sps_overview",
  "/analytics/202606/shop/sps/metrics",
  "/account_health/202606/sps/overview",
  "/account_health/202606/shop/overview",
  "/account_health/202606/overview",
];

// Procura em qualquer resposta um número chamado "score" (a nota de 0 a 5)
function procurarNota(respostas: unknown[]): number | null {
  const visitar = (v: unknown, chave = ""): number | null => {
    if (typeof v === "number" && /score/i.test(chave) && v >= 0 && v <= 1000) return v;
    if (typeof v === "string" && /score/i.test(chave) && v.trim() !== "" && !isNaN(Number(v))) return Number(v);
    if (v && typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const r = visitar(x, k);
      if (r != null) return r;
    }
    return null;
  };
  for (const r of respostas) {
    const n = visitar(r);
    if (n != null) return n;
  }
  return null;
}

const dia = (t: number) => new Date(t).toISOString().slice(0, 10);

export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const { data } = await supabaseAdmin().from("tiktok_connections").select("shop_id, shop_name, store_name, seller_name, region, refresh_expires_at, last_synced_at").eq("store_id", user.id);
  const lojas = await Promise.all(
    (data ?? []).map(async (c) => {
      const base = {
        shop_id: c.shop_id as string,
        nome: (c.store_name || c.shop_name || c.shop_id) as string,
        vendedor: (c.seller_name as string | null) ?? null,
        regiao: (c.region as string | null) ?? null,
        autorizacao_ate: (c.refresh_expires_at as string | null) ?? null,
      };
      const ac = await tokenTikTok(user.id, base.shop_id).catch(() => null);
      if (!ac) return { ...base, erro: "Sem acesso: reconecte em Integrações" };

      const contar = async (status: string): Promise<number | null> => {
        try {
          const d = await ttsRequest<{ total_count?: number; products?: unknown[] }>("POST", "/product/202309/products/search", ac.token, {
            query: { page_size: 1 },
            body: { status },
            shopCipher: ac.cipher,
          });
          return Number(d.total_count ?? (d.products?.length ?? 0));
        } catch {
          return null;
        }
      };
      const chaves = Object.keys(STATUS) as (keyof typeof STATUS)[];
      const contagens = await Promise.all(chaves.map((k) => contar(STATUS[k])));
      const produtos = Object.fromEntries(chaves.map((k, i) => [k, contagens[i]])) as Record<keyof typeof STATUS, number | null>;

      const agora = Date.now();
      const tentativas: { rota: string; ok: boolean; resposta?: unknown; erro?: string }[] = [];
      const tentar = async (rota: string, query: Record<string, string | number>) => {
        try {
          const r = await ttsRequest<Bruto>("GET", rota, ac.token, { query, shopCipher: ac.cipher });
          tentativas.push({ rota, ok: true, resposta: r });
        } catch (e) {
          tentativas.push({ rota, ok: false, erro: e instanceof Error ? e.message : String(e) });
        }
      };
      await Promise.all([
        tentar("/analytics/202405/shop/performance", { start_date_ge: dia(agora - 30 * 86400000), end_date_lt: dia(agora + 86400000), granularity: "ALL", currency: "LOCAL" }),
        ...CANDIDATOS_SPS.map((rota) => tentar(rota, {})),
      ]);
      const sps = procurarNota(tentativas.filter((t) => t.ok && t.rota !== "/analytics/202405/shop/performance").map((t) => t.resposta));
      const texto = JSON.stringify(tentativas);
      return { ...base, produtos, nota: sps, tentativas: JSON.parse(texto.length > 6000 ? JSON.stringify(tentativas.map((t) => ({ ...t, resposta: t.resposta ? "(resposta grande, omitida)" : undefined }))) : texto) };
    })
  );
  return NextResponse.json({ lojas });
}
