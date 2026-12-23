// Estado da conexão de ADS de cada conta (Mercado Livre, Shopee e TikTok) e o texto que o cliente vê.
// Sem nada de servidor: a rota de teste e a tela usam o mesmo arquivo.

export type CanalConexao = "ml" | "shopee" | "tiktok";

// ok: lendo os anúncios. sem_ads: a conta não usa o produto de anúncios do marketplace.
// sem_permissao: o marketplace recusou a leitura (autorização sem a permissão de anúncios).
// reconectar: o acesso venceu. nao_conectado: falta conectar. indisponivel: a leitura ainda não está liberada no sistema.
export type EstadoAds = "ok" | "sem_ads" | "sem_permissao" | "reconectar" | "nao_conectado" | "indisponivel" | "erro";

export type AcaoAds = "reconectar_ml" | "reautorizar_shopee" | "conectar_tiktok" | "abrir_integracoes";

// Resultado de um teste feito no servidor (as linhas técnicas não levam token).
export type SondaAds = { estado: EstadoAds; tecnico: string[]; info?: string };

export type ConexaoAds = {
  canal: CanalConexao;
  id: string;
  nome: string;
  estado: EstadoAds;
  titulo: string;
  detalhe: string;
  acao: AcaoAds | null;
  tecnico: string[];
};

export const NOME_CANAL_ADS: Record<CanalConexao, string> = { ml: "Mercado Livre", shopee: "Shopee", tiktok: "TikTok Shop" };

const ERRO_GENERICO = "O marketplace respondeu com erro. Tente de novo em alguns minutos; se continuar, copie o relatório técnico e envie ao suporte.";

// Texto e ação de cada estado, por marketplace.
export function textoConexao(canal: CanalConexao, estado: EstadoAds, info?: string): { titulo: string; detalhe: string; acao: AcaoAds | null } {
  if (canal === "ml") {
    switch (estado) {
      case "ok":
        return { titulo: "Conectado", detalhe: `Lendo gasto, vendas e campanhas do Product Ads${info ? ` (${info})` : ""}.`, acao: null };
      case "sem_ads":
        return {
          titulo: "Product Ads não ativado",
          detalhe:
            "Esta conta ainda não usa a Publicidade do Mercado Livre. Ative o Product Ads no Mercado Livre e teste de novo. O Mercado Livre exige reputação amarela ou melhor, 15 dias de cadastro e vendas mínimas.",
          acao: null,
        };
      case "sem_permissao":
        return { titulo: "Precisa reconectar", detalhe: "O Mercado Livre não liberou a leitura dos anúncios desta conta. Reconecte a conta para autorizar de novo.", acao: "reconectar_ml" };
      case "reconectar":
        return { titulo: "Precisa reconectar", detalhe: "O acesso a esta conta venceu. Reconecte para voltar a ler os anúncios.", acao: "reconectar_ml" };
      case "nao_conectado":
        return { titulo: "Nenhuma conta conectada", detalhe: "Conecte uma conta do Mercado Livre em Integrações.", acao: "abrir_integracoes" };
      default:
        return { titulo: "Não consegui ler", detalhe: ERRO_GENERICO, acao: null };
    }
  }
  if (canal === "shopee") {
    switch (estado) {
      case "ok":
        return { titulo: "Conectado", detalhe: `Lendo gasto, saldo e desempenho dos anúncios${info ? ` (${info})` : ""}.`, acao: null };
      case "sem_permissao":
        return {
          titulo: "Precisa reautorizar",
          detalhe: "A Shopee não liberou a leitura dos anúncios desta loja. Reautorize a loja; se o aviso continuar, a liberação de Ads da Shopee para o sistema ainda está pendente.",
          acao: "reautorizar_shopee",
        };
      case "reconectar":
        return { titulo: "Precisa reautorizar", detalhe: "O acesso a esta loja venceu. Reautorize para voltar a ler os anúncios.", acao: "reautorizar_shopee" };
      case "nao_conectado":
        return { titulo: "Nenhuma loja conectada", detalhe: "Conecte uma loja da Shopee em Integrações.", acao: "abrir_integracoes" };
      default:
        return { titulo: "Não consegui ler", detalhe: ERRO_GENERICO, acao: null };
    }
  }
  switch (estado) {
    case "ok":
      return { titulo: "Conectado", detalhe: `Lendo gasto, saldo e campanhas do GMV Max${info ? ` (${info})` : ""}.`, acao: null };
    case "indisponivel":
      return { titulo: "Ainda não disponível", detalhe: "A leitura dos anúncios da TikTok (GMV Max) ainda não está liberada no sistema.", acao: null };
    case "nao_conectado":
      return { titulo: "Não conectado", detalhe: "Conecte a conta de anúncios da TikTok (a mesma do GMV Max) para ver gasto e campanhas.", acao: "conectar_tiktok" };
    case "sem_permissao":
    case "reconectar":
      return { titulo: "Precisa conectar de novo", detalhe: "A TikTok recusou o acesso a esta conta de anúncios. Conecte de novo para autorizar.", acao: "conectar_tiktok" };
    default:
      return { titulo: "Não consegui ler", detalhe: ERRO_GENERICO, acao: null };
  }
}

export function montarConexao(canal: CanalConexao, id: string, nome: string, s: SondaAds): ConexaoAds {
  return { canal, id, nome, estado: s.estado, ...textoConexao(canal, s.estado, s.info), tecnico: s.tecnico };
}
