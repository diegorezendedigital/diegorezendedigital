-- Afiliados nas vendas (Mercado Livre, Shopee e TikTok Shop): comissão paga ao afiliado/criador e de onde veio a venda.
-- affiliate_fee é a parte de fees_total que foi para o afiliado (não é uma cobrança a mais).
alter table public.sales add column if not exists affiliate_fee numeric not null default 0;
alter table public.sales add column if not exists affiliate_percent numeric;
alter table public.sales add column if not exists sale_origin text;      -- live | video | vitrine | anuncio | afiliado
alter table public.sales add column if not exists affiliate_handle text; -- @ do criador
notify pgrst, 'reload schema';
