-- TikTok Shop como marketplace: as vendas e os anúncios importados da TikTok apontam para esta linha.
-- (O sistema também cria esta linha sozinho na primeira importação; rodar este SQL é opcional e seguro de repetir.)
insert into public.marketplaces (id, name, commission_percent, fixed_fee, extra_percent) values
  ('tiktok_shop', 'TikTok Shop', 6, 6, 6)
on conflict (id) do nothing;
