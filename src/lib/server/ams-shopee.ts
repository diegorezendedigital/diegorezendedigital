// Afiliados da Shopee (AMS, Affiliate Marketing Solution). Só leitura. Módulo "ams" da Open Platform v2:
//   GET /api/v2/ams/get_affiliate_performance        -> desempenho de cada afiliado (vendas, comissão, pedidos)
//   GET /api/v2/ams/get_open_campaign_added_product  -> produtos que estão na campanha aberta, com a comissão de cada um
// Os nomes dos parâmetros e dos campos vêm de conectores de terceiros (a documentação oficial bloqueia a leitura):
// cada chamada tem tentativas alternativas e o relatório técnico mostra o que a Shopee respondeu.
import { shopeeGet, tokenShopee } from "@/lib/server/shopee";
import { numero, texto } from "@/lib/ads-tiktok";

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

export type AfiliadoAms = { id: string; nome: string; pedidos: number | null; vendas: number | null; comissao: number | null; cliques: number | null };
export type ProdutoAms = { id: string; nome: string; comissaoPct: number | null; status: string; vendas: number | null; comissao: number | null };
export type ResultadoAms<T> = { itens: T[] | null; avisos: string[]; tecnico: string[] };

// Primeiro campo numérico que existir, na ordem dada
const num = (x: Obj, ...chaves: string[]): number | null => {
  for (const c of chaves) {
    const v = numero(x[c]);
    if (v != null) return v;
  }
  return null;
};
const txt = (x: Obj, ...chaves: string[]): string => {
  for (const c of chaves) {
    const v = texto(x[c]);
    if (v) return v;
  }
  return "";
};

// Primeira lista de objetos dentro da resposta (a Shopee muda o nome da lista de uma chamada para outra)
export function listaDaResposta(resp: unknown, prof = 0): Obj[] {
  if (prof > 4) return [];
  if (Array.isArray(resp)) return resp.filter(ehObj);
  if (!ehObj(resp)) return [];
  for (const k of Object.keys(resp)) {
    const v = resp[k];
    if (Array.isArray(v) && v.some(ehObj)) return v.filter(ehObj);
  }
  for (const k of Object.keys(resp)) {
    const sub = listaDaResposta(resp[k], prof + 1);
    if (sub.length) return sub;
  }
  return [];
}

export function lerAfiliado(x: Obj): AfiliadoAms | null {
  const id = txt(x, "affiliate_id", "affiliateId", "id");
  const nome = txt(x, "affiliate_name", "affiliateName", "name", "nickname", "username");
  if (!id && !nome) return null;
  return {
    id: id || nome,
    nome: nome || `Afiliado ${id}`,
    pedidos: num(x, "orders", "order_count", "placed_orders", "total_orders", "item_sold"),
    vendas: num(x, "sales", "gmv", "total_sales", "order_amount", "sale_amount"),
    comissao: num(x, "commission", "total_commission", "commission_amount", "expense"),
    cliques: num(x, "clicks", "click_count"),
  };
}

export function lerProduto(x: Obj): ProdutoAms | null {
  const id = txt(x, "item_id", "itemId", "product_id", "id");
  const nome = txt(x, "item_name", "product_name", "name", "title");
  if (!id && !nome) return null;
  let pct = num(x, "commission_rate", "commissionRate", "rate", "seller_commission_rate");
  if (pct != null && pct > 0 && pct <= 1) pct = pct * 100; // vem como 0,12 em alguns campos
  return { id: id || nome, nome: nome || `Produto ${id}`, comissaoPct: pct, status: txt(x, "status", "campaign_status", "open_campaign_status"), vendas: num(x, "sales", "gmv", "order_amount"), comissao: num(x, "commission", "commission_amount") };
}

async function tentar<T>(token: string, shopId: string, caminho: string, variantes: Record<string, string | number>[], tecnico: string[]): Promise<{ lista: Obj[]; ok: boolean; acesso: boolean }> {
  let acesso = false;
  for (const params of variantes) {
    try {
      const r = await shopeeGet<{ response?: unknown }>(token, shopId, caminho, params);
      const lista = listaDaResposta(r.response);
      tecnico.push(`OK   GET ${caminho} ${JSON.stringify(params)} · ${lista.length} registro(s)${lista[0] ? ` · campos: ${Object.keys(lista[0]).slice(0, 14).join(", ")}` : ""}`);
      return { lista, ok: true, acesso };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/permission|auth|access|token|scope|forbid/i.test(msg)) acesso = true;
      tecnico.push(`FALHOU GET ${caminho} ${JSON.stringify(params)} · ${msg}`);
    }
  }
  return { lista: [], ok: false, acesso };
}

const MSG_ACESSO = "A Shopee recusou o acesso aos afiliados. O app precisa ter a permissão do módulo de afiliados (AMS) e a loja precisa ser autorizada de novo em Integrações.";

export async function afiliadosAms(storeId: string, shopId: string, dias: 7 | 30): Promise<ResultadoAms<AfiliadoAms>> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) throw new Error("Essa loja da Shopee não está conectada.");
  const tecnico: string[] = [`Loja ${shopId} · ${dias} dias`];
  const periodo = dias === 7 ? "Last7d" : "Last30d";
  const base = { page_no: 1, page_size: 50 };
  const r = await tentar(token, shopId, "/api/v2/ams/get_affiliate_performance", [{ period_type: periodo, order_type: "ConfirmedOrder", channel: "AllChannel", ...base }, { period_type: periodo, ...base }, base], tecnico);
  const avisos: string[] = [];
  if (!r.ok) avisos.push(r.acesso ? MSG_ACESSO : "Não consegui ler o desempenho dos afiliados da Shopee. Veja o relatório técnico.");
  const itens = r.ok ? ((r.lista.map(lerAfiliado).filter(Boolean) as AfiliadoAms[]).sort((a, b) => (b.vendas ?? 0) - (a.vendas ?? 0))) : null;
  if (r.ok && !itens?.length) avisos.push("A Shopee não informou afiliados com vendas neste período.");
  return { itens, avisos, tecnico };
}

export async function produtosAms(storeId: string, shopId: string): Promise<ResultadoAms<ProdutoAms>> {
  const token = await tokenShopee(storeId, shopId);
  if (!token) throw new Error("Essa loja da Shopee não está conectada.");
  const tecnico: string[] = [`Loja ${shopId}`];
  const r = await tentar(token, shopId, "/api/v2/ams/get_open_campaign_added_product", [{ page_no: 1, page_size: 50 }, { page_no: 1, page_size: 50, status: "Ongoing" }], tecnico);
  const avisos: string[] = [];
  if (!r.ok) avisos.push(r.acesso ? MSG_ACESSO : "Não consegui ler os produtos da campanha de afiliados. Veja o relatório técnico.");
  const itens = r.ok ? (r.lista.map(lerProduto).filter(Boolean) as ProdutoAms[]) : null;
  if (r.ok && !itens?.length) avisos.push("Nenhum produto da loja está na campanha aberta de afiliados.");
  return { itens, avisos, tecnico };
}
