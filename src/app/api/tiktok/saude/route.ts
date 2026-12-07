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

// Endereços da versão 202611 (o caminho completo, com a versão, é o que entra na assinatura do pedido).
// A nota da loja (SPS) pode não existir para lojas do Brasil: nesse caso a tela mostra "indisponível", não erro.
const ROTA_SAUDE = "/analytics/202611/shop_performances/overview";
const ROTA_NOTA_PRODUTOS = "/analytics/202611/product_scores";
export const MERCADO_NAO_SUPORTADO = /market|region|country|not support|unsupported|not available|nao suportad|not eligible/i;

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

// Lista de notas por produto: acha a primeira lista de objetos da resposta e pega id, nome e nota de cada item
function resumirNotasProdutos(r: unknown) {
  const achar = (v: unknown): Record<string, unknown>[] | null => {
    if (Array.isArray(v) && v.length && typeof v[0] === "object") return v as Record<string, unknown>[];
    if (v && typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) {
      const f = achar(x);
      if (f) return f;
    }
    return null;
  };
  const lista = achar(r) ?? [];
  const itens = lista.map((o) => {
    const chaves = Object.keys(o);
    const kNota = chaves.find((k) => /score/i.test(k) && (typeof o[k] === "number" || (typeof o[k] === "string" && !isNaN(Number(o[k])))));
    const kId = chaves.find((k) => /product_?id|^id$/i.test(k));
    const kNome = chaves.find((k) => /title|name/i.test(k));
    return { id: kId ? String(o[kId]) : "", nome: kNome ? String(o[kNome]) : "", nota: kNota ? Number(o[kNota]) : null };
  });
  const comNota = itens.filter((i) => i.nota != null);
  return { estado: "ok" as const, total: itens.length, itens: (comNota.length ? comNota.sort((a, b) => (a.nota ?? 0) - (b.nota ?? 0)) : itens).slice(0, 8) };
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
        tentar(ROTA_SAUDE, {}),
        tentar(ROTA_NOTA_PRODUTOS, { page_size: 20 }),
      ]);
      const tSaude = tentativas.find((t) => t.rota === ROTA_SAUDE);
      const sps = tSaude?.ok ? procurarNota([tSaude.resposta]) : null;
      const saude: { estado: "ok" | "indisponivel" | "sem_permissao" | "erro"; detalhe?: string } = tSaude?.ok
        ? { estado: "ok" }
        : /105005|scope|access denied/i.test(tSaude?.erro ?? "")
          ? { estado: "sem_permissao", detalhe: tSaude?.erro }
          : MERCADO_NAO_SUPORTADO.test(tSaude?.erro ?? "")
            ? { estado: "indisponivel", detalhe: tSaude?.erro }
            : { estado: "erro", detalhe: tSaude?.erro };
      const tProd = tentativas.find((t) => t.rota === ROTA_NOTA_PRODUTOS);
      const notaProdutos = tProd?.ok ? resumirNotasProdutos(tProd.resposta) : { estado: /105005|scope|access denied/i.test(tProd?.erro ?? "") ? "sem_permissao" : MERCADO_NAO_SUPORTADO.test(tProd?.erro ?? "") ? "indisponivel" : "erro", detalhe: tProd?.erro };
      const texto = JSON.stringify(tentativas);
      return { ...base, produtos, nota: sps, saude, nota_produtos: notaProdutos, tentativas: JSON.parse(texto.length > 6000 ? JSON.stringify(tentativas.map((t) => ({ ...t, resposta: t.resposta ? "(resposta grande, omitida)" : undefined }))) : texto) };
    })
  );
  return NextResponse.json({ lojas });
}
