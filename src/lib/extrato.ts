// Extrato real de um pedido, buscado no marketplace quando o painel do pedido abre (usado no servidor e na tela)

export type TipoLinhaExtrato = "comissao" | "fixa" | "afiliado" | "servico" | "imposto" | "outro";

// Um valor cobrado no pedido, sempre positivo (o que saiu da venda)
// Parte de uma linha, como na página Minha Renda da Shopee (ex.: taxa de transação dentro da taxa de serviço).
// menos: valor que reduz a linha (ex.: ajuste por participação em ação comercial).
// conta: a conta do valor, como a Shopee explica (ex.: "R$ 44,99 × 18,6%" ou "R$ 4,50 × 2 itens").
export type SubLinhaExtrato = { rotulo: string; valor: number; detalhe?: string; menos?: boolean; conta?: string };
export type LinhaExtrato = { rotulo: string; valor: number; tipo: TipoLinhaExtrato; detalhe?: string; sub?: SubLinhaExtrato[] };

export type Extrato = {
  mp: string;
  situacao: "real" | "estimado"; // estimado: a TikTok ainda não liquidou o pedido
  fonte: string; // de onde vieram os números, em linguagem do cliente
  linhas: LinhaExtrato[]; // somadas no total
  total: number;
  extras: LinhaExtrato[]; // outros valores do extrato que não entram na soma (mostrados para conferência)
  resumo: { frete?: number; repasse?: number };
  // Conta de conferência: venda − taxas − frete comparada com o que o marketplace diz que você recebe
  conferencia?: { rotulo: string; recebe: number; diferenca: number };
  pedidos: string[];
};

export type RespostaExtrato =
  | { ok: true; extrato: Extrato; gravado: number }
  | { ok: false; motivo: "sem_conexao" | "sem_extrato" | "erro"; mensagem: string };
