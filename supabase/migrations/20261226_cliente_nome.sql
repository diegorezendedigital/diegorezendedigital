-- Nome do cliente de cada venda, para a tabela e o painel do pedido.
-- Vem da sincronização (nome do comprador no marketplace) e, quando a nota fiscal é lida, do destinatário da nota (vale mais).
-- Só o nome: documento, endereço e contato do comprador não são guardados. Pode rodar mais de uma vez.
alter table public.sales add column if not exists cliente_nome text;
