-- Situação de envio de cada venda, lida na sincronização de cada marketplace:
-- envio_status: aguardando | despachado | entregue | nao_entregue | devolucao | cancelado
-- envio_detalhe: o passo, em português (ex.: "etiqueta impressa", "a caminho"); envio_em: quando foi lido.
alter table public.sales add column if not exists envio_status text;
alter table public.sales add column if not exists envio_detalhe text;
alter table public.sales add column if not exists envio_em timestamptz;
create index if not exists sales_envio_status_idx on public.sales (store_id, envio_status);
