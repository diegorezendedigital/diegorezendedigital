# Contexto para o Claude Code — Diego Rezende Digital

Resumo da conversa com o Claude (24/11/2026) para continuar o trabalho no Claude Code.

## Projeto

- App **Diego Rezende Digital — Assessoria Marketplace**: Next.js 14 (App Router), TypeScript, Tailwind, Supabase e Vercel.
- Repositório: `github.com/diegorezendedigital/diegorezendedigital` (branch `main`; o deploy na Vercel publica em www.diegorezendedigital.com.br).
- Vercel: team `team_3KtjYgCV86V0zrkitbQljVnS`, projeto `prj_laXUt6rSaOTfG2JyKSgEcNtY9R5R`.
- Versão atual: **v2.101.1** (commit `994d914`).
- Responder ao Diego sempre em português, de forma simples e direta. Confirmar com ele antes de criar ou alterar dados de produção.

## O que foi feito agora

### 1. Gerador "Gerar kits dos anúncios" (v2.101.1)

Onde fica: Produtos → Armazém → aba "KIT / Produto aleatório".

Como funciona:

- Lê os SKUs de kit dos anúncios, no padrão `KIT<n>-<TIPO>-<MODELO>-<COR(es)>-<TAMANHO>` (ex.: `KIT2-BERM-SP-CINZACAZUL-G`).
- Acha no armazém a peça do mesmo modelo e tamanho e cria o kit com custo = n × custo da peça. O custo é igual em todas as cores, então as cores do kit são ignoradas.
- Mostra uma prévia só de leitura e depois o botão "Criar N kit(s)". É idempotente.

Arquivos:

- `src/lib/kits.ts`
- `src/app/api/kits/gerar/route.ts`
- `src/components/GerarKits.tsx`
- gancho em `src/app/dashboard/produtos/armazem/page.tsx`

### 2. Rodado em produção

- 40 kits criados e 152 anúncios ligados. Custos: R$ 40 (KIT2), R$ 60 (KIT3) e R$ 100.

### 3. Reprocessar sem custo

- Pedidos → "Reprocessar sem custo", período 25/08 a 24/11, todas as lojas.
- Só preenche vendas com custo 0 e sem custo manual, usando o custo atual do armazém. Pode ser repetido sem risco.
- Resultado: de 108 vendas sem custo, 78 foram resolvidas (30 eram vendas de kit).

### 4. Produtos cadastrados à mão pela interface (R$ 20,00 cada, produto único)

- `BERM-SP` (SKU genérico, sem cor e sem tamanho): a variação Marinho de um anúncio da Shopee (Polo Ecommerce) vem com o SKU cortado "BERM-SP".
- `BERM-SP-Chumbo-G`, `BERM-SP-Bege-GG` e `BERM-SP-CINZA-CLARO-G1`.

Regra do Diego: peça da bermuda = R$ 20; kit = quantidade × R$ 20 (2 → R$ 40, 3 → R$ 60, 4 → R$ 80, 5 → R$ 100). Pedidos com 2, 3 e 4 itens conferidos: R$ 40, R$ 60 e R$ 80.

## Modelo de dados (resumo)

- `products.tipo`: `'unico' | 'multi' | 'kit'`. Composição em `product_components(kit_id, component_id, quantity)`.
- Triggers recalculam o custo do kit: `recalcular_kit`, `kit_recalcula_composicao`, `produto_recalcula_kits`.
- Histórico de custo: trigger `produto_registra_custo` → tabela `product_costs`. Índice único `products_store_sku_uidx (store_id, sku)`.
- `listings(sku, title, product_id, marketplace_id, units)` e `sales(sku, title, cost_price, product_id, listing_id)`.
- Casamento de SKU tolerante: helpers `chaveSku`, `chaveSkuFraca` e `IndiceSku` (procurar no repositório).
- Reprocesso: rota `/api/vendas/reprocessar-custos` (modo `sem_custo_atual`). A tela divide o período em até 25 fatias no navegador; se a aba dormir ou fechar no meio, basta rodar de novo.

## Ainda sem custo (30 vendas, 21 produtos) — dependem do Diego

| Grupo | Vendas | SKUs | O que falta |
|---|---|---|---|
| Existem no armazém, sem custo | 11 | `2616-pijama-Bege-6`; jaqueta infantil `2612-Cinza-2/8/10/12/16` e `2612-Preto-6/8`; `WED-JUV-CLA-16` (9 produtos) | O Diego informar o custo de cada um |
| Jaquetas masculinas | 14 | `JA-PELU-MASC-1C-` (Azul-M, Azul-P, Azul-G2, Preto-G, Preto-P, Cinza Granito-P) e `JA-BB-MASC-1C-` (M, P) (8 SKUs) | Não existem no armazém; há parecidos com o tamanho antes da cor (ex.: `JA-PELU-MASC-1C-P-Azul`) |
| BER-SPA | 3 | `BER-SPA-PRET-G` (2 vendas) e `BER-SPA` (1 venda; anúncio "5 Peças" a R$ 225, SKU cortado) | Custo e cadastro |
| Polo Chumbo Azulado | 2 | `CAM-POLI-Chumbo Azulado-M` e `-GG` | No armazém o nome é `CAM-POLI-Chumbo-Azul-M/GG`. Possível solução: cadastrar os SKUs dos anúncios com o mesmo custo dessa polo |

## Pendências antigas (confirmar o estado real)

- **Saída (emissão de NF-e, v2.102.0):** o Diego pediu para voltar depois.
- **Revisão do TikTok Shop (28/11/2026):** v2.102.0 no ar (importação de pedidos somente leitura, webhook `/api/tiktok/webhook`, cron de recuperação). No Partner Center: escopos enxutos (Finance, Order, Shop Authorized), webhook cadastrado, loja de teste "Loja Teste Diego Rezende Digital" com 3 pedidos de teste (SKUs LETRA-MDF-MAD e LETRA-MDF-BRA). Chamadas conferidas na ferramenta de teste de API (lojas autorizadas, lista e detalhe de pedidos). Falta: conta de revisão isolada (master próprio, criada pelo Diego no Supabase), conexão da loja de teste por ela, vídeo e reenvio. Não conectar a loja de teste à conta real do Diego.
- **ADS do TikTok (v2.140.0, menu "ADS", aba `ads_tiktok`):** saldo da conta, gasto do dia/período e valores por campanha GMV Max, com pausar/ativar (nunca exclui). Código em `src/lib/server/tiktok-ads.ts` (API de Marketing da TikTok v1.3), rotas `/api/tiktok/ads/*` e tela `src/app/dashboard/ads-tiktok/page.tsx`. Foi escrito SEM acesso real à API (nomes de campos e endpoints vêm de documentação de terceiros): o botão "Copiar relatório" da tela traz o diagnóstico para ajustar. Depende de o Diego criar o app em business-api.tiktok.com/portal (aprovação), pôr `TIKTOK_ADS_APP_ID`/`TIKTOK_ADS_APP_SECRET` na Vercel e rodar a migration `20261217_tiktok_ads_conexoes.sql`. Ainda não existe: editar orçamento/ROAS da campanha.
- **Migrations** `20261211` (devoluções), `20261212` (tiktok_connections) e `20261213_notas_fiscais.sql`: ver se já rodaram no Supabase de produção. O Claude que escreveu este resumo não tinha acesso ao banco de produção.
- **Supabase Auth:** Site URL e redirects.
- Custo no armazém do `CAM-POLI-Verde Militar-M`.
- Conferir a grafia do e-mail "hz@".

## Cuidados

- No ambiente anterior não dava para rodar o build completo (sem rede): rodar o build e o type-check de verdade antes de publicar.
- O MCP do Supabase só enxergava um projeto pausado e não produtivo: **não restaurar**. Tudo em produção foi feito pela interface do app.

## Ideias (não decididas)

- Rodar o gerador de kits automaticamente após cada sincronização de anúncios.
- Alertar quando o custo de uma cor mudar sozinho (o kit assume custo igual entre as cores).
- Reconhecer anúncios de várias peças sem prefixo KIT (ex.: `BER-SPA`) e evitar a sugestão "Parecido: BERM-SP" para eles.
- Revisar o preço dos pedidos de 2 a 4 bermudas: com o custo certo, os que foram conferidos deram −R$ 8,46 (2 itens), +R$ 0,47 (3 itens) e −R$ 4,61 (4 itens).
