// Tipos da caixa de entrada (Perguntas): usados pelo servidor e pela tela
export type Canal = "pergunta" | "pos_venda" | "avaliacao" | "chat";
export type MP = "mercado_livre" | "shopee" | "tiktok";

// Uma mensagem dentro da conversa
export type Balao = {
  id: string;
  de: "comprador" | "vendedor" | "sistema";
  texto: string;
  data: string; // ISO
  nota?: number | null; // estrelas, quando é avaliação
  midia?: string | null; // endereço da imagem, quando a mensagem é uma foto
};

// Uma conversa (um item da lista)
export type Conversa = {
  chave: string;
  mp: MP;
  conta: string;
  contaNome: string;
  canal: Canal;
  id: string; // id usado para responder (pergunta, pacote, avaliação ou conversa)
  titulo: string; // nome do comprador
  avatar?: string | null;
  produto?: string | null;
  produtoId?: string | null;
  imagem?: string | null;
  link?: string | null;
  data: string; // última atividade
  previa: string; // última mensagem
  naoLidas: number;
  pendente: boolean; // o comprador está esperando resposta
  nota?: number | null;
  mensagens?: Balao[]; // já completas (pergunta, avaliação, pós-venda); nos chats vêm de /api/perguntas/conversa
  extra?: Record<string, string>;
};

export type Fonte = {
  mp: MP;
  conta: string;
  contaNome: string;
  chave: string;
  nome: string;
  rota: string;
  estado: "ok" | "sem_permissao" | "indisponivel" | "erro";
  qtd: number;
  detalhe?: string;
};
