import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { MARKETPLACE_TT } from "@/lib/server/tiktok-pedidos";
import { lerCriador, textoCriador } from "@/lib/criador";
import type { Fonte } from "@/lib/atribuicao-criador";

// Grava nas vendas o criador (@) que o arquivo "Pedidos de afiliados" do Seller Center informa. É o dado da própria TikTok, então fica
// gravado como CONFIRMADO ("=@fulano") e o cruzamento automático nunca mais troca nem apaga. De quebra, compara com o que o app tinha
// deduzido antes e devolve a taxa de acerto (serve para saber o quanto confiar nos @ automáticos dos dias que não estão no arquivo).
// O arquivo é lido na tela (lib/importar-afiliados); aqui chegam só pedido, @ e de onde veio, em lotes.

export type LinhaImportada = { pedido: string; criador: string; fonte: Fonte };
export type RespostaImportacao = {
  recebidos: number;
  invalidos: number; // linhas com pedido ou @ fora do formato (não gravadas)
  encontrados: number; // pedidos do arquivo que existem nas vendas importadas do app
  naoEncontrados: number; // cancelados, de fora do período importado ou de outra loja
  exemplosNaoEncontrados: string[];
  gravados: number; // pedidos que ganharam (ou trocaram) o @ confirmado agora
  jaConfirmados: number; // já estavam com este mesmo @ confirmado
  origemAtualizada: number;
  // O que o app tinha deduzido antes, pedido por pedido (só pedidos que tinham um @ do cruzamento, não confirmado)
  tinhaCerto: number; // @ "certo" do cruzamento
  certoAcertou: number;
  tinhaProvavel: number; // @ "provável" (lista de candidatos)
  provavelIncluia: number; // o criador certo estava entre os candidatos
  provavelAcertouPrimeiro: number; // e era o primeiro da lista
  semPalpite: number; // estavam sem @
  trocouConfirmado: number; // tinham outro @ confirmado e o arquivo manda outro (o arquivo vale)
};

export const MAX_LINHAS_IMPORTACAO = 1500;
const FONTES = new Set(["live", "video", "vitrine", ""]);
const ARROBA = /^[\p{L}\p{N}._-]{1,50}$/u;
const PEDIDO = /^\d{10,24}$/;
const LOTE = 100;

type Venda = { id: string; order_number: string | null; sale_origin: string | null; affiliate_handle: string | null };

export async function importarCriadores(storeId: string, linhasBrutas: unknown, cliente?: ReturnType<typeof supabaseAdmin>): Promise<RespostaImportacao> {
  const admin = cliente ?? supabaseAdmin();
  const r: RespostaImportacao = {
    recebidos: 0, invalidos: 0, encontrados: 0, naoEncontrados: 0, exemplosNaoEncontrados: [], gravados: 0, jaConfirmados: 0, origemAtualizada: 0,
    tinhaCerto: 0, certoAcertou: 0, tinhaProvavel: 0, provavelIncluia: 0, provavelAcertouPrimeiro: 0, semPalpite: 0, trocouConfirmado: 0,
  };
  const lista = Array.isArray(linhasBrutas) ? linhasBrutas : [];
  r.recebidos = lista.length;

  // 1 linha válida por pedido (a última vale)
  const porPedido = new Map<string, { criador: string; fonte: Fonte }>();
  for (const x of lista as Record<string, unknown>[]) {
    const pedido = String(x?.pedido ?? "").trim();
    const criador = String(x?.criador ?? "").trim().replace(/^@+/, "");
    const fonte = String(x?.fonte ?? "") as Fonte;
    if (!PEDIDO.test(pedido) || !ARROBA.test(criador) || !FONTES.has(fonte)) {
      r.invalidos++;
      continue;
    }
    porPedido.set(pedido, { criador, fonte });
  }
  if (!porPedido.size) return r;

  if ((await admin.from("sales").select("affiliate_handle").limit(1)).error) throw new Error("Falta rodar a migração 20261216_afiliados_vendas.sql no Supabase (colunas de afiliado das vendas).");

  // O que já está gravado para esses pedidos (só desta loja, só TikTok)
  const ids = Array.from(porPedido.keys());
  const vendas = new Map<string, Venda[]>();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await admin
      .from("sales")
      .select("id, order_number, sale_origin, affiliate_handle")
      .eq("store_id", storeId)
      .eq("marketplace_id", MARKETPLACE_TT)
      .in("order_number", ids.slice(i, i + LOTE))
      .limit(1000);
    if (error) throw new Error(error.message);
    for (const v of (data ?? []) as Venda[]) {
      const k = String(v.order_number ?? "");
      if (!k) continue;
      vendas.set(k, [...(vendas.get(k) ?? []), v]);
    }
  }

  // Decide o que gravar em cada pedido e confere o palpite antigo
  const grupos = new Map<string, { criador: string; fonte: Fonte; pedidos: string[] }>(); // criador+fonte -> pedidos
  const soOrigem = new Map<Fonte, string[]>(); // já tem o @ certo; só a origem muda
  for (const [pedido, novo] of Array.from(porPedido.entries())) {
    const linhasVenda = vendas.get(pedido);
    if (!linhasVenda?.length) {
      r.naoEncontrados++;
      if (r.exemplosNaoEncontrados.length < 8) r.exemplosNaoEncontrados.push(pedido);
      continue;
    }
    r.encontrados++;
    const antigo = linhasVenda.map((v) => lerCriador(v.affiliate_handle)).find(Boolean) ?? null;
    const origemAtual = linhasVenda.map((v) => v.sale_origin ?? "").find(Boolean) ?? "";
    const mesmoCriador = !!antigo && antigo.principal.toLowerCase() === novo.criador.toLowerCase();

    if (antigo?.confirmado) {
      if (!mesmoCriador) r.trocouConfirmado++;
    } else if (!antigo) r.semPalpite++;
    else if (!antigo.provavel) {
      r.tinhaCerto++;
      if (mesmoCriador) r.certoAcertou++;
    } else {
      r.tinhaProvavel++;
      if (antigo.candidatos.some((c) => c.toLowerCase() === novo.criador.toLowerCase())) r.provavelIncluia++;
      if (mesmoCriador) r.provavelAcertouPrimeiro++;
    }

    const mudaOrigem = !!novo.fonte && novo.fonte !== origemAtual;
    if (antigo?.confirmado && mesmoCriador) {
      r.jaConfirmados++;
      if (mudaOrigem) soOrigem.set(novo.fonte, [...(soOrigem.get(novo.fonte) ?? []), pedido]);
      continue;
    }
    const k = `${novo.criador.toLowerCase()}|${novo.fonte}`;
    const g = grupos.get(k) ?? { criador: novo.criador, fonte: novo.fonte, pedidos: [] };
    g.pedidos.push(pedido);
    grupos.set(k, g);
    if (mudaOrigem) r.origemAtualizada++;
  }

  // Grava por criador (um lote de pedidos de cada vez)
  for (const g of Array.from(grupos.values())) {
    for (let i = 0; i < g.pedidos.length; i += LOTE) {
      const lote = g.pedidos.slice(i, i + LOTE);
      const { error } = await admin
        .from("sales")
        .update({ affiliate_handle: textoCriador([g.criador], true, true), ...(g.fonte ? { sale_origin: g.fonte } : {}) })
        .eq("store_id", storeId)
        .eq("marketplace_id", MARKETPLACE_TT)
        .in("order_number", lote);
      if (error) throw new Error(error.message);
      r.gravados += lote.length;
    }
  }
  for (const [fonte, pedidos] of Array.from(soOrigem.entries())) {
    for (let i = 0; i < pedidos.length; i += LOTE) {
      const { error } = await admin
        .from("sales")
        .update({ sale_origin: fonte })
        .eq("store_id", storeId)
        .eq("marketplace_id", MARKETPLACE_TT)
        .in("order_number", pedidos.slice(i, i + LOTE));
      if (error) throw new Error(error.message);
      r.origemAtualizada += pedidos.slice(i, i + LOTE).length;
    }
  }
  return r;
}
