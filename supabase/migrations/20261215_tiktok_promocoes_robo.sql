-- Regras do robô de promoções automáticas da TikTok Shop: cria uma promoção por período só com os SKUs que mantêm a margem mínima.
create table if not exists public.tiktok_promo_rules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  shop_id text not null,
  nome text not null default 'Promoção automática',
  tipo text not null default 'DIRECT_DISCOUNT',   -- DIRECT_DISCOUNT | FIXED_PRICE | FLASHSALE
  desconto_teto numeric not null default 15,      -- desconto máximo (%): cada SKU recebe o maior desconto que mantém a margem mínima dele, até este teto
  duracao_horas int not null default 24,          -- cada promoção criada dura isso; a seguinte começa quando a anterior acaba
  so_promo_auto boolean not null default true,    -- só SKUs com “Promo auto” ligado e margem mínima definida no armazém
  ativo boolean not null default false,
  ultima_execucao timestamptz,
  ultimo_resultado jsonb,
  total_criadas int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists tiktok_promo_rules_store on public.tiktok_promo_rules (store_id, shop_id);
alter table public.tiktok_promo_rules enable row level security;
-- Sem policy de leitura de propósito: só o servidor lê e grava (chave de serviço).
notify pgrst, 'reload schema';
