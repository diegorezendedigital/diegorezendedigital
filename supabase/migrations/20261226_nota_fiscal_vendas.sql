-- Nota fiscal de cada venda, lida no marketplace (por enquanto, Mercado Livre), para a tabela de pedidos mostrar
-- se a nota foi lida sem buscar de novo:
-- nf_status: lida | sem_nota (o marketplace não tem a nota); nf_numero e nf_total: da nota lida; nf_em: quando foi lida.
-- Pode rodar mais de uma vez.
alter table public.sales add column if not exists nf_status text;
alter table public.sales add column if not exists nf_numero text;
alter table public.sales add column if not exists nf_total numeric(12,2);
alter table public.sales add column if not exists nf_em timestamptz;
