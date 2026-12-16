// Cópia do SQL de supabase/migrations/20261217_tiktok_ads_conexoes.sql, para a tela oferecer o "copiar" quando a tabela faltar no banco.
export const SQL_ADS_TIKTOK = `-- ADS da TikTok (GMV Max): conta de anúncios autorizada pelo vendedor (uma linha por conta). Os tokens só são lidos pelo servidor.
create table if not exists public.tiktok_ads_conexoes (
  store_id uuid not null references public.stores(id) on delete cascade,
  advertiser_id text not null,
  advertiser_name text,
  moeda text,
  fuso text,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  escopo jsonb,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  primary key (store_id, advertiser_id)
);
alter table public.tiktok_ads_conexoes enable row level security;
-- Sem policy de leitura de propósito: a tabela guarda tokens. A tela lê pela API do servidor.
notify pgrst, 'reload schema';
`;
