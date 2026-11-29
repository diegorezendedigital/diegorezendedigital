// Tipos e textos que a página, a criação de promoção e o robô usam em comum
export type Sku = {
  produto_id: string; sku_id: string; titulo: string; variacao: string; seller_sku: string; preco: number; estoque: number;
  armazem_id: string | null; custo: number | null; margem: number | null; minimo: number; preco_minimo: number | null; desconto_max: number | null; promo_auto: boolean;
};

export const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const TIPOS: Record<string, string> = { DIRECT_DISCOUNT: "Desconto de produto", FIXED_PRICE: "Preço fixo", FLASHSALE: "Oferta relâmpago" };
export const dataHora = (s: number) => (s ? new Date(s * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

// A TikTok responde 105005 quando o acesso da loja não inclui a permissão do app exigida pela consulta
export const faltaPermissao = (m: string) => /\[105005\]|does not include any scope/i.test(m);
export const AVISO_PERMISSAO =
  "A TikTok recusou porque o acesso desta loja ainda não tem a permissão do app para esta consulta. Depois que a permissão for liberada no Partner Center do TikTok, use Reconectar em Integrações para a loja receber o acesso novo.";
