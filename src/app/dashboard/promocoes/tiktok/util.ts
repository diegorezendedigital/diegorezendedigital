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

// Promoções lidas da TikTok (mesmos campos que a API devolve)
export type Origem = "loja" | "relampago" | "afiliado" | "live";
export type Atividade = { id: string; titulo: string; tipo: string; status: string; nivel: string; inicio: number; fim: number; criada: number; origem: Origem; extra?: Record<string, unknown> };
export type Item = {
  id: string; produto_id: string; nivel: "produto" | "sku"; preco: number | null; desconto: string | null; limite: number | null; limite_por_cliente: number | null;
  sku?: string; nome?: string; imagem?: string; custo?: number | null; lucro?: number | null; margem?: number | null; calculo?: Calculo | null;
};
export type Calculo = { preco: number; custo: number; taxa_pct: number; taxa_fixa: number; taxa_tiktok: number; afiliado_pct: number; afiliado: number; ads_pct: number; ads: number; frete: number; impostos: number; regime: string; lucro: number; margem: number };
export type Detalhe = Atividade & { itens: Item[]; amostra: Record<string, unknown> | null; bruto?: Record<string, unknown>; erro_itens?: string };

// Configuração da margem por origem da oferta relâmpago: comissão do afiliado e gasto com anúncio (ROAS), em % do preço
export type OrigemMargem = "relampago" | "afiliado" | "live";
export type ConfigMargem = Record<OrigemMargem, { comissao: number; ads: number }>;
export const CONFIG_MARGEM_PADRAO: ConfigMargem = {
  relampago: { comissao: 0, ads: 0 },
  afiliado: { comissao: 8, ads: 0 },
  live: { comissao: 0, ads: 0 },
};

export const ORIGENS: Record<Origem, string> = { loja: "Preço base da loja", relampago: "Oferta relâmpago da loja", afiliado: "Oferta do afiliado", live: "Oferta de LIVE" };

// Promoção que ainda dá para encerrar/duplicar (acontecendo ou programada)
export const viva = (status: string) => /^(ONGOING|NOT_START)/i.test(status);

// "encerra em 3 h" / "encerra em 2 dias"; vazio quando não faz sentido
export function restante(fim: number, agora = Math.floor(Date.now() / 1000)): string {
  const s = fim - agora;
  if (s <= 0) return "";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 48 * 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} dias`;
}
