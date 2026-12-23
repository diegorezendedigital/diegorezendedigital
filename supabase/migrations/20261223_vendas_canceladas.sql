-- Vendas canceladas: quando o marketplace cancela um pedido que já tinha virado venda, a venda sai de "sales"
-- (deixa de contar no faturamento, no custo e no lucro em todas as telas) e fica guardada aqui,
-- para a parte "Cancelados" da tela de pedidos. Quem grava é o servidor (sincronização); a loja só lê.

create table if not exists public.vendas_canceladas (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  marketplace_id text,
  ml_user_id text,                                   -- conta/loja do marketplace
  order_number text,
  pack_id text,
  external_id text not null,                         -- o mesmo da venda (pedido:item)
  sku text,
  title text,
  quantity numeric not null default 1,
  sale_price numeric not null default 0,
  cost_price numeric not null default 0,
  sold_at timestamptz,
  cancelled_at timestamptz not null default now(),   -- quando o marketplace cancelou (ou quando o sistema viu)
  motivo text,
  dados jsonb,                                       -- a venda como estava antes do cancelamento
  unique (store_id, external_id)
);
create index if not exists vendas_canceladas_loja_data on public.vendas_canceladas (store_id, sold_at desc);

alter table public.vendas_canceladas enable row level security;
drop policy if exists "Loja ve as vendas canceladas" on public.vendas_canceladas;
create policy "Loja ve as vendas canceladas" on public.vendas_canceladas
  for select to authenticated using (store_id = (select public.loja_do_usuario()));
