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
- **Criador (@) dos pedidos de afiliado da TikTok (v2.141.0):** a TikTok NÃO põe o criador no pedido. Caminhos, do mais certo ao menos: (1) lista oficial `POST /affiliate_seller/202410/orders/search` (precisa do escopo `seller.affiliate_collaboration.read`, que o app do Diego ainda NÃO tem; a TikTok precisa aprovar), grava `=@x`; (2) importar o arquivo "Pedidos de afiliados" do Seller Center (tela: painel de criadores em Pedidos e Afiliados TikTok → "Importar arquivo do Seller Center"; `src/lib/importar-afiliados.ts` acha as colunas por título e por conteúdo, `src/components/ImportarAfiliados.tsx`, rota `/api/tiktok/criadores/importar`, módulo `src/lib/server/tiktok-criadores-importar.ts`), grava `=@x`; (3) cruzamento dos pedidos do dia com os relatórios Analytics de vídeos/LIVEs (`src/lib/atribuicao-criador.ts`, "motor v2": classes de pedidos iguais, pacotes por vídeo/LIVE com níveis de evidência, contagem por programação dinâmica; pedido de vitrine/cancelado não derruba o dia; "certa" só quando nenhum outro criador poderia ter fechado o pedido). Formato gravado em `sales.affiliate_handle`: `=@x` CONFIRMADO pela TikTok (o cruzamento nunca troca nem apaga, mesmo no "Refazer todos"; entra na conta como ponto fixo), `@x` certo pelo cruzamento, `~@a|@b` provável. O motor foi escrito e medido só com dias simulados (não houve acesso à API real): o relatório da TikTok conta pedido cancelado e pode somar frete; nomes de campos do pedido (`payment.total_amount`) e das colunas do arquivo do Seller Center são suposições. Dia com 35+ pedidos ou LIVE muito grande ainda pode ficar sem @ (estouro de combinações). Para checar um dia de verdade: importar o arquivo e ler a linha "o que o app tinha deduzido antes" (taxa de acerto do cruzamento).
- **Criador (@) com relatório "atrasado" (v2.141.1), visto com dados reais de 15/12/2026 (primeiro relatório real do Diego):** o relatório de LIVEs trazia `latest_available_date` = dia anterior, mas já listava a LIVE do dia (com vendas certas); o app esperava a data e deixava o dia inteiro sem @. Agora `porRelatorios` (src/lib/server/tiktok-criadores.ts) só espera quando o relatório está atrasado E sem nenhuma venda do dia; atrasado com vendas = usa o que chegou, não apaga nada já gravado (`lido: false`), não troca @ certo já gravado (nem no "Refazer") e, se os relatórios não cobrem todos os pedidos (pedidos e unidades), rebaixa para "provável" o que não tem prova direta (sala da LIVE / confirmado, `Resultado.direto`); as rodadas seguintes refazem os prováveis. A hora das LIVEs/vídeos vem SEM fuso e é de Brasília (a sala da LIVE nasce ~25 s antes do início): `epoch()` lê como -03:00 (o servidor é UTC e lia 3 h a menos, o que errava a janela de horário da LIVE). A LIVE 202609 não aceita `sort_field=gmv` (erro 28001022): a consulta sem ordem vem primeiro. Fatos confirmados no relatório real: o pedido traz a sala da LIVE (= id da LIVE do relatório) nos pedidos de LIVE (3 de 3); os vídeos trazem `products` na própria lista; existe vídeo com 1 pedido e `gmv` 0 (o motor trata como valor desconhecido, no máximo provável). O relatório ("Copiar relatório") agora tem a linha "Conferência das LIVEs".
- **Pedidos: período em um calendário só (v2.141.2):** os campos "De" e "Até" (`<input type=date>`) viraram um campo "Datas" com `SeletorPeriodo` (`src/components/SeletorPeriodo.tsx`, o mesmo dos Afiliados e do painel de criadores): toca na data inicial e depois na final; os atalhos Hoje/Ontem/7 dias/30 dias/Este mês ficam ao lado (prop `acao`) e cabem em uma linha a partir de 360 px. O calendário muda `de` e `ate` em duas chamadas seguidas, então `carregar()` descarta a resposta de consulta antiga (`seqCarga`), senão a 1ª consulta (só o dia tocado), se terminasse por último, sobrescrevia a lista. Devoluções (`src/app/dashboard/devolucoes/page.tsx`) ainda usa os dois campos de data.
- **Etiqueta de produto do Full, Mercado Livre (v2.143.0):** rota `/etiqueta-produto-mercado-livre-full` (componente `src/components/ConversorProduto.tsx`). O seller solta o PDF "Lista de produtos e instruções de preparação" do inbound; `src/lib/pdf-leitura.ts` (leitor de PDF sem dependência: texto com posição, FlateDecode, fontes TrueType/Type0 com ToUnicode) e `src/lib/etiquetas-full/inbound-ml.ts` (remonta a tabela PRODUTO/UNIDADES/IDENTIFICAÇÃO pela posição; ATENÇÃO: o cabeçalho do PDF real vem escrito "IDENTIFIÇÃO", nunca casar o texto exato) extraem Código ML, Código universal, SKU, título, unidades e identificação; testado no PDF real e num PDF gerado pelo Chrome (46 itens). A tela é editável (marcar, corrigir, adicionar à mão). O código de barras é SEMPRE o Código ML (Code 128, `codificarCode128`), nunca o EAN; itens "Código universal" vêm desmarcados. Saída em `src/lib/etiquetas-full/etiqueta-produto.ts` (PDF vetorial, Helvetica): A4 com 18 por folha (63,5 × 46,6 mm; margem esquerda 7,25, topo 8,7, passo 66,0 × 46,6, com ajuste fino) ou rolo térmico de 2 colunas 40 × 25 mm (largura total 83 mm e espaço de 3 mm são SUPOSIÇÕES, editáveis; 203 dpi). Decodificado a partir dos pixels (134 módulos, checksum ok). Falta: Diego imprimir e testar leitura/alinhamento (e dizer se a etiqueta do ML usa outra simbologia). Amazon, Shopee e Magalu: só "em breve" no cartão "Etiquetas Full" da página inicial (Mercado Livre › volume e produto). Não há página-hub ainda.
- **Etiqueta de produto, v2.143.1:** um PDF por produto (botão por produto + "Baixar todos em um .zip", `src/lib/zip-simples.ts`, zip sem compressão); cada etiqueta leva bem pequeno "<frete> · n/total" (numeração por produto); prévia por produto. Aba "Conversor ZPL" no cabeçalho da home e das duas páginas de ferramenta.
- **Hub de marketplaces, v2.143.2:** a aba "Conversor ZPL" do cabeçalho abre `/conversor-zpl` (Mercado Livre com Volume e Produto; Shopee, Amazon e Magalu "em breve"). Logos oficiais enviados pelo Diego em `public/logos/*.png` (recortados), exibidos por `src/components/LogoMarketplace.tsx`.
- **Crédito nas etiquetas, v2.143.4:** texto minúsculo cinza "gerado por: diegorezendedigital.com.br" em todos os PDFs (produto: `CREDITO` em `etiqueta-produto.ts`; volume: rodapé de cada etiqueta em `src/lib/zpl/pdf.ts`, Helvetica 6 pt, a 3 pt da borda de baixo da etiqueta).
- **Shopee, v2.144.0:** `/etiqueta-produto-shopee-full` (mesmo `ConversorProduto` com `marca="shopee"`) lê o PDF FBSIN "Shopee Picking List" (`src/lib/etiquetas-full/inbound-shopee.ts`; colunas pelos runs do cabeçalho; Shopee SKU ID vem quebrado em 2 linhas e é emendado; ASN `INBRFSP...` vira o número do envio) e gera a etiqueta igual ao Print Barcode da Shopee (60 × 40 mm: título `Nome:variação`, QR do Shopee SKU ID, `seller sku:`, `barcode:`, `whs skuid:`), também em rolo 2 colunas 40 × 25 mm e A4 (18). Variação nunca é cortada do título. `/etiqueta-zpl-shopee-para-pdf-volume` reaproveita `ConversorZpl` (o ZPL da caixa da Shopee é um bitmap ~DGR 816 × 1218 por etiqueta; o conversor já gera 100x150 retrato, igual ao original). Hub `/conversor-zpl` com os links da Shopee. Amazon e Magalu ainda "em breve".
- **v2.144.1:** etiqueta ZPL deitada (largura > 1,1 × altura, ex.: caixa da Shopee 150 × 100) é girada 90° no sentido horário em `converter.ts` e fica em pé em 100x150/A4 (pedido do Diego, com imagem de exemplo).
- **Conversor de etiqueta ZPL em PDF, página pública (v2.142.0, formatos ajustados na v2.142.1):** rota `/etiqueta-zpl-mercado-livre-para-pdf-volume` (nome do jeito que o Diego pediu). Na página inicial, o cartão da coluna "Material gratuito" segue a árvore que o Diego definiu: Mercado Livre › Etiqueta volume › dois links, "ZPL para etiqueta PDF 100x150 mm" e "ZPL para etiqueta PDF A4 dividida por cada etiqueta com 100x150" (o 2º abre a mesma página com `?formato=a4`, lido no navegador em `ConversorZpl`). Os dois formatos são os ÚNICOS da tela (o Diego não quis o seletor com "A4 com 1"): `100x150` = uma etiqueta por página, página exata de 100 × 150 mm (etiqueta até 8% fora, como 4 × 6 pol, é ajustada; etiqueta de outro tamanho fica com a página do tamanho dela e a tela avisa); `a4` = folha A4 em 4 partes de 105 × 148,5 mm (2 × 2), uma etiqueta centralizada em cada, sem aumentar (100 × 150 sai a 99%, sem margem na folha: se a impressora cortar a borda, a saída é abrir margem). Foi uma leitura do pedido "A4 dividida por cada etiqueta com 100x150"; se ele quis outro arranjo (2 por folha em tamanho exato, por exemplo), ajustar `paginar` em `src/lib/zpl/pdf.ts`. Roda 100% no navegador (o arquivo não sai do aparelho; sem API de terceiros, sem dependência nova). Código em `src/lib/zpl/`: `interpretador.ts` (lê o ZPL e monta uma lista de figuras em pontos: ^FO/^FT, ^A (fonte 0 e A–H), ^FB, ^FH, ^CI, ^GB/^GC/^GE/^GD, ^GF e ~DG/^XG, ^BY, ^BC/^B3/^B2/^BE/^BU/^B8/^BQ, ^FR/^LR, ^PO/^PM, ^PQ, ^LH/^LS/^LT), `qr.ts` (QR Code modelo 2, conferido bit a bit com o reportlab e lido pelo OpenCV), `codigos.ts` (Code 128 — modo N começa no conjunto B como a impressora; modo A escolhe sozinho —, Code 39, ITF, EAN/UPC), `compactacao.ts` (inflate e leitor de .zip), `desenho.ts` (canvas; texto aproximado com fonte do sistema, a fonte 0 da Zebra não existe no navegador), `pdf.ts` (PDF mínimo, imagem em cinza + FlateDecode; os dois formatos acima) e `converter.ts` (junta tudo; resolução automática pelo tamanho da etiqueta; limite de 1000 etiquetas). Tela: `src/components/ConversorZpl.tsx`. NÃO desenha Data Matrix (^BX), PDF417 (^B7) e outros: aparece uma caixa tracejada no lugar e um aviso. Ainda não foi testado com uma etiqueta de volume do Full de verdade (não achei exemplo público): pedir ao Diego um ZPL real para calibrar fonte, tamanho e códigos.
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

## v2.145.0: novo visual "mar e céu" no site inteiro
- Tokens do Tailwind trocados (tailwind.config.js): brand/ink = azul-petróleo #0A3342, paper #F7FBFC, gold = verde-natureza #6FD3AA (lucro e destaques), sky = azul-claro, line #D6E8F0; escala slate com tom de mar. Isso muda o painel (dashboard) junto, sem mexer em cada tela.
- Fontes: Familjen Grotesk (títulos e texto) e JetBrains Mono (números). Antes: Outfit.
- Cantos: rounded-lg 8, xl 10, 2xl 12, 3xl 14 px (nem quadrado, nem redondo). Botões .btn/.btn-ghost com 10 px.
- Página inicial refeita (céu com onda, recibo de exemplo, seção "Ferramentas gratuitas" com as logos reais de public/logos). Marca: componente MarcaCodigo (código de barras pequeno).
- Páginas públicas: cabeçalho com MarcaCodigo, botões de 10 px, rótulos sem caixa-alta; avisos de atenção em âmbar (antes usavam gold).
- Cores roxas fixas (hex) trocadas pelas novas em dashboard e componentes. Não foi possível conferir visualmente no sandbox (sem Next/Tailwind): conferir no site publicado.

## v2.146.0: home com seções de destaque e perguntas frequentes (inspirado no Hunter Hub, sem a parte de preços)
- Página inicial: duas seções alternadas (Calculadora de lucro e Etiquetas do Full), cada uma com texto, botão e um painel azul-claro com cartões de dados sobrepostos (valores de exemplo, não reais).
- Nova seção "Tire suas dúvidas" com 5 perguntas em lista (details/summary, sem JavaScript). Respostas só com fatos já verdadeiros das ferramentas.
- Não foi incluída faixa de números (clientes/faturamento) porque não há números reais para mostrar. Seção de preços não foi pedida.

## v2.146.1: ondas animadas e painel da calculadora em petróleo
- Home: as duas linhas da onda do topo deslizam devagar (CSS, 22 s e 30 s, em sentidos opostos); desligam com prefers-reduced-motion.
- Seção da calculadora: painel em azul-petróleo escuro com cartões brancos.

## v2.146.2: ondas do topo mais fortes, com degradê e brilho
- Linhas com degradê (verde-água e azul), brilho por cópia desfocada (filtro SVG) e fio branco fino por cima. O degradê repete a cada 1440 para o loop não ter emenda.

## v2.146.3: ondas com aspecto de tubo e brilhos que piscam
- Linhas mais grossas, pontas e junções arredondadas; fio branco no topo. Estrelinhas de 4 pontas (classe brilho-a) piscam em tempos diferentes e correm junto com a onda.

## v2.146.4: fim dos roxos (calculadora e painel)
- tailwind.config.js: escalas indigo, violet e fuchsia redefinidas (indigo = petróleo/azul, violet = verde-água, fuchsia = teal), então tudo que usava esses nomes muda junto (CalculadoraCanal, painel). Hex roxos soltos trocados.

## v2.147.0: tela de ADS com Mercado Livre, Shopee e TikTok Shop (menu "ADS" -> /dashboard/ads)
- Abas: Mercado Livre, Shopee, TikTok Shop (a aba TikTok reaproveita a tela antiga /dashboard/ads-tiktok). Cada aba (ML/Shopee, componente `AdsCanal`): gasto de hoje, gasto no mês, saldo (quando existe), métricas do período (gasto, vendas pelo anúncio, ROAS, ACOS, pedidos, custo/pedido, cliques, impressões, CTR, CPC), gasto por dia no mês e, no ML, as campanhas. Só leitura. Permissão: mesma aba `ads_tiktok` (rótulo renomeado).
- Mercado Livre (`src/lib/server/ads-ml.ts`, Product Ads): GET /advertising/advertisers?product_id=PADS (Api-Version 1) -> advertiser_id/site; GET /marketplace/advertising/{SITE}/advertisers/{ID}/product_ads/campaigns -> campanhas; GET /marketplace/advertising/{SITE}/product_ads/campaigns/{ID}?date_from&date_to&metrics=...&aggregation_type=DAILY -> números por dia (cost, clicks, prints, units_quantity, total_amount...). Cada chamada tem fallback para o caminho antigo /advertising/.... ML NÃO tem endpoint de saldo (a tela mostra o orçamento da campanha). Exige reputação amarela+ e Product Ads ativo.
- Shopee (`src/lib/server/ads-shopee.ts`, módulo ads da Open Platform v2): GET /api/v2/ads/get_total_balance (saldo) e GET /api/v2/ads/get_all_cpc_ads_daily_performance (start_date/end_date DD-MM-AAAA; campos expense, impression, clicks, broad_order, broad_gmv). O app precisa da permissão do módulo Ads e a loja precisa autorizar de novo depois.
- TikTok: continua na API de Marketing (gasto GMV Max), código em tiktok-ads.ts.
- Rotas novas: /api/ads/contas (contas ML e lojas Shopee) e /api/ads/resumo?canal=ml|shopee&conta=&periodo=. Botão "Copiar relatório técnico" traz uma linha por chamada.
- ESCRITO SEM ACESSO REAL às APIs (campos e caminhos vêm da documentação; a Shopee bloqueou a leitura da documentação oficial, então os nomes dos campos da Shopee vêm de conectores de terceiros): conferir o relatório técnico na primeira abertura e ajustar.

## v2.148.0: Afiliados com Mercado Livre, Shopee e TikTok; recomendação do UpSeller na home
- Menu "Afiliados" -> /dashboard/afiliados (abas ML, Shopee, TikTok; a aba TikTok reaproveita a tela antiga). A permissão continua na aba `afiliados_tiktok` (rótulo renomeado).
- Shopee: (1) "Comissão por pedido" usa a tabela sales (affiliate_fee). O sync da Shopee (api/shopee/sync) agora lê `ams_commission_fee` (ou `order_ams_commission_fee`) do extrato (get_escrow_detail), SOMA essa comissão em fees_total (antes não entrava: o lucro vinha maior que o real) e grava affiliate_fee/affiliate_percent/sale_origin="afiliado". Precisa das colunas da migration 20261216_afiliados_vendas.sql. NOME DO CAMPO NÃO CONFIRMADO com dado real: se o extrato usar outro nome, a comissão fica 0 como antes. (2) "Ranking de afiliados" = GET /api/v2/ams/get_affiliate_performance. (3) "Produtos nas campanhas" = GET /api/v2/ams/get_open_campaign_added_product. Código em src/lib/server/ams-shopee.ts e rota /api/afiliados/shopee; parâmetros e campos vêm de conectores de terceiros (documentação oficial bloqueada), com tentativas alternativas e "Copiar relatório técnico". Exige a permissão do módulo AMS no app e nova autorização da loja.
- Mercado Livre: aba só com aviso (a API não informa afiliado por venda). Decisão do Diego.
- Home: seção "ERP que eu recomendo" com link de indicação do UpSeller (`LINK_UPSELLER` em src/app/page.tsx), aviso de link de indicação (rel="sponsored") e série de vídeos "UpSeller do zero" (`SERIE_UPSELLER`: preencher o campo `youtube` com o id de cada vídeo; sem id aparece "Em breve"). O benefício está escrito como "15 dias grátis do plano pago inicial, resgatados após o cadastro" porque é o que a central de ajuda da UpSeller descreve. Sem logo nem fotos da UpSeller (uso de marca não verificado); textos próprios.

## v2.149.0 — Alerta de contas na tela inicial
- `src/lib/alertas-contas.ts` (puro): junta saúde de Mercado Livre (nível de reputação amarelo/laranja/vermelho + reclamações/cancelamentos > 2%), Shopee (nota ruim/precisa melhorar, pontos de penalidade, métricas fora da meta) e TikTok Shop (produtos congelados/desativados = grave; reprovados = atenção). Conta sem acesso vira aviso de reconexão; Shopee que não liberou leitura não gera alarme.
- `src/app/dashboard/page.tsx`: faixa `role="alert"` logo abaixo do cabeçalho (vermelha se houver caso grave, âmbar senão), lista conta, canal, motivos e link "Ver". Some quando tudo está bem.
- Não verificado com contas reais; limiares do ML seguem a cor de reputação do próprio ML.

## v2.150.0 — Logo e imagens do UpSeller na home
- Imagens enviadas por Diego em `public/upseller/` (logo.png, banner-app.webp, recursos.webp); usadas na seção `#upseller` da home (logo em tile branco ao lado do título; banner e quadro de recursos abaixo do bloco principal).

## v2.150.1 — Logo completo do UpSeller (ícone + nome) no topo da seção da home; substitui logo.png.

## v2.150.2 — Removidos banner e quadro de recursos do UpSeller da home (Diego não gostou); fica só o logo completo.

## v2.151.0 — Aba Pedidos mais simples e organizada
- Topo: "Reprocessar pedidos" fica como ação principal; reprocessar sem custo, reprocessar custos e testar nota ficam em "Mais ações".
- Barra de progresso na cor da marca (sem roxo).
- Resumo em dois blocos: principais (Pedidos, Faturamento, Sobrou, Margem/ROI) e "Onde o faturamento foi gasto" (custo, taxa, impostos, fretes).
- Gráfico de destino do faturamento na paleta da marca. Nenhuma informação foi removida.

## v2.151.1 — Pedidos: tabela com cabeçalho fixo e barra de rolagem horizontal visível (rolagem própria da tabela, até 72vh). Removido o corte de 2xl que impedia rolar.

## v2.152.0 — Calculadora Shopee (gratuita e paga): aviso do subsídio Pix (5% de R$ 80 a R$ 499,99; até 8% acima de R$ 500), com o preço que o comprador paga no Pix. Não altera a comissão.

## v2.152.1 — Aviso Pix da Shopee reduzido a uma linha (aparece a partir de R$ 80).

## v2.153.0 — Dashboard inicial: bloco "Anúncios ativos" por marketplace (ML, Shopee, TikTok Shop), com total e quantidade por conta.
- Nova rota `src/app/api/anuncios/resumo/route.ts` (só leitura): ML items/search status=active; Shopee get_item_list NORMAL; TikTok products/search ACTIVATE.

## v2.154.0 — Dashboard inicial: bloco "Ads no mês" com gasto em ads do mês (total e por marketplace) e TACOS (gasto em ads ÷ faturamento do mês, no mesmo marketplace).
- Nova rota `src/app/api/ads/mes/route.ts` (só leitura): soma o mês de ML (resumoMl), Shopee (resumoShopee) e TikTok Ads (montarResumo) em cada conta; exige aba ads_tiktok.
- Faturamento vem das vendas já carregadas na home (sale_price, mês corrente, por marketplace_id).

## v2.155.0 — ADS: chamadas corrigidas e teste de conexões por conta
- Mercado Livre (`src/lib/server/ads-ml.ts`): os endereços antigos de campanhas foram desligados pelo ML (404 "No static resource"). Agora: anunciante em `GET /advertising/advertisers?product_id=PADS` (Api-Version 1; 404 "No permissions found" = Product Ads não ativado); números em `GET /advertising/{SITE}/advertisers/{ID}/product_ads/campaigns/search` (api-version 2), com fallback do prefixo `/marketplace`: período com `metrics_summary=true` e por dia com `aggregation_type=DAILY`; se a lista de métricas der 400, tenta as essenciais; sem lista por dia, pede os totais de hoje e do mês. 401/403 = falta a permissão de Publicidade no app (DevCenter) e a conta reconecta.
- Shopee (`src/lib/server/ads-shopee.ts`): `get_all_cpc_ads_daily_performance` em blocos de até 30 dias com início antes do fim (`blocosDatas` em `src/lib/ads-canal.ts`); `error_not_found` = sem dado; GMV Max por `POST get_gms_campaign_performance` (só agregado) somado ao CPC, com a composição em `ResumoCanal.partes` (conferir com a Central do Vendedor se a Shopee já inclui o GMV Max no CPC).
- Teste de conexões: `GET /api/ads/conexoes` (sondas `sondarMl`, `sondarShopee`, `sondarContaAds`) e `src/components/ConexoesAds.tsx` no topo da tela de ADS: estado por conta, botão Reconectar/Reautorizar/Conectar e relatório técnico. Textos em `src/lib/ads-conexoes.ts`.
- TikTok: o app da API de Marketing NÃO está configurado (faltam `TIKTOK_ADS_APP_ID` e `TIKTOK_ADS_APP_SECRET` na Vercel). O cliente vê "ainda não disponível" (sem instruções internas). Passos do dono: criar o app em business-api.tiktok.com/portal (Ad Account Management, Ads Management, Reporting/GMV Max), Advertiser redirect URL `https://www.diegorezendedigital.com.br/api/tiktok/ads/callback`, esperar aprovação, pôr as duas chaves na Vercel e publicar; a tabela vem de `supabase/migrations/20261217_tiktok_ads_conexoes.sql`.
- Pendente (TikTok): a partir de 28/02/2027 a TikTok não aceita mais pausar/ativar GMV Max por `/campaign/status/update/` (usado em `mudarStatusCampanha`); migrar para o endpoint de GMV Max antes disso.
- Nada disso foi testado com contas reais.

## v2.156.0 — Pedidos: tabela em uma linha por pedido + painel lateral do pedido (simulação A aprovada)
- `src/app/dashboard/pedidos/page.tsx` (só computador; a lista do celular não mudou): 15 colunas fixas em uma linha (`table-fixed`, `whitespace-nowrap`, `min-w-[1480px]`), valores sem "R$" (`num()`; o aviso acima da tabela diz que é em R$), produto e SKU cortados com o texto completo no título. Na ordem por data (padrão) a lista vem separada por dia ("Hoje", "Ontem", dia da semana) com subtotal; ordenada por outra coluna, lista única. Total geral fixo no rodapé. Todas as dicas (Tip) de antes foram mantidas.
- Clique no pedido abre `src/components/PainelPedido.tsx`: itens, edição do custo de cada item (mesma `salvarCusto`, senha master, resposta mostrada no próprio painel), conta "Para onde foi a venda" (venda → comissão → afiliado → frete → repasse → impostos → custo → sobrou), margem e ROI, frete do comprador, copiar número e, no Mercado Livre, link para o detalhe da venda. Fecha no X, no fundo ou com Esc.
- Não conferido com dados reais na tela.

## v2.157.0 — Pedidos: coluna Pedido padronizada e comissão em detalhe no painel
- Tabela (`src/app/dashboard/pedidos/page.tsx`): número do pedido completo com botão de copiar ao lado (`BotaoCopiar`, não abre o painel), loja e horário no mesmo tamanho, fonte e cor, com o mesmo espaço entre eles. Coluna Pedido em 22,5% e tabela com `min-w-[1640px]` (as outras colunas mantêm a largura em px).
- Painel (`src/components/PainelPedido.tsx`): seção "Comissão em detalhe" com partes que somam exatamente o total cobrado (por item, depois somadas): percentual (com a taxa e a faixa da tabela, ou o efetivo quando o marketplace cobrou menos), taxa fixa por unidade × quantidade, outras taxas (diferença: serviço, transação, cupom), comissão do afiliado (%, origem, criador), total descontado, lista por item no pacote e de onde vêm os números. Mercado Livre: o total é a tarifa do pedido (`sale_fee`); a separação entre percentual e custo fixo usa a tabela do ML. Shopee/TikTok: o total vem do extrato (ou da tabela, sem extrato) e a divisão segue a tabela.
- Próximo passo possível: buscar as linhas do extrato do marketplace ao abrir o pedido (Shopee get_escrow_detail, TikTok statement_transactions, ML orders + listing_prices) para trocar a divisão pela tabela pelos valores reais.
- Não conferido com dados reais na tela.

## v2.158.0 — Pedidos em páginas
- `src/app/dashboard/pedidos/page.tsx`: acima de 50 pedidos a lista (computador e celular) vem em páginas de 50, 100 ou 200 (`Paginacao`, `OPCOES_POR_PAGINA`), com "Mostrando X a Y de N pedidos", Anterior/Próxima e números de página. Volta para a página 1 quando muda período, busca, filtros, ordem ou itens por página; salvar um custo mantém a página.
- O resumo do topo e o total do rodapé ("Total do período") continuam somando o período inteiro. Cabeçalho e subtotal de cada dia somam o dia inteiro; dia que continua na outra página mostra "(continuação)" e o subtotal só aparece onde o dia termina.
- Não conferido com dados reais na tela.

## v2.158.1 — Pedidos: coluna Pedido alinhada
- A célula Pedido virou uma grade com colunas fixas (logo 18px, número 8.5rem, copiar 24px, loja flexível, horário 2.75rem ou 5.25rem na lista sem dias): número, copiar, loja e horário ficam alinhados de uma linha para outra. Coluna em 24% e tabela com `min-w-[1680px]`.

## v2.159.0 — Painel do pedido: comissão pelo extrato real do marketplace
- Rota nova `POST /api/vendas/extrato` (`src/app/api/vendas/extrato/route.ts`), só leitura: recebe `sale_ids` do pedido aberto, confere que são do usuário (`store_id`), do mesmo marketplace e da mesma conta (`ml_user_id`, ou a conta do anúncio em venda antiga) e busca no marketplace. Devolve `RespostaExtrato` (`src/lib/extrato.ts`) com o total gravado na venda para comparar.
- `src/lib/server/extrato-venda.ts`:
  - Mercado Livre: `GET /orders/{id}` de cada pedido do pacote; tarifa real = `sale_fee` × quantidade; percentual e custo fixo separados com `taxaDoAnuncio` (listing_prices da categoria e do tipo de anúncio; avisa quando o percentual cobrado difere da tabela atual).
  - Shopee: `get_escrow_detail` (comissão, taxa de serviço, transação, cartão, cupom do vendedor, comissão do afiliado AMS; outros campos de tarifa aparecem fora da soma), frete líquido e `escrow_amount` (você recebe).
  - TikTok Shop: `statement_transactions` (liquidado) ou `orders/unsettled` na janela de ±10 min da criação (estimado); lê cada taxa dos objetos `*fee*tax*breakdown*`, sinal pelo total do extrato, receita, frete e repasse.
- Painel (`PainelPedido.tsx`): busca ao abrir (cache de 10 min na sessão), mostra a divisão pela tabela enquanto carrega ou se falhar (com o motivo), selo "Valores reais da …" ou "Estimado pela TikTok", total do extrato, aviso quando difere do gravado, frete e "você recebe", outros valores fora da soma, de onde vêm os números. A página remonta o painel por pedido (`key`).
- Não testado com contas reais (sem acesso daqui às APIs dos marketplaces). Erros técnicos vão para o log do servidor; o cliente vê mensagem simples.

## v2.159.1 — Pedidos: horário perto da loja
- Coluna da loja com largura fixa (7.5rem, nome longo corta com o nome inteiro no título) e grade alinhada à esquerda: o horário fica logo depois da loja, ainda alinhado entre as linhas.

## v2.159.2 — Painel do pedido: "Comissão em detalhe" recolhida
- A seção começa fechada: o cabeçalho é um botão com seta (aria-expanded) que mostra o total da comissão e o % da venda. Ao abrir, aparece o detalhe e só então o extrato é buscado no marketplace (economiza chamadas às APIs).

## v2.160.0 — Pedidos: coluna Qtd separada
- Coluna "Qtd" (unidades do pedido) logo depois de Produto, centralizada, em destaque quando passa de 1, ordenável (`ColOrdem` "qtd"); com vários itens, o título mostra a quantidade de cada SKU. O nome do produto ficou sem o "1×".
- Subtotal do dia e total do período mostram as unidades vendidas na coluna Qtd. Tabela com 16 colunas e `min-w-[1730px]`.

## v2.161.0 — Shopee: comissão e taxa de serviço líquidas (rebates) + Qtd antes de Produto
- Shopee BR (anúncio da Open Platform, recap de 21/07/2026): `get_escrow_detail` traz `net_commission_fee` e `net_service_fee` (valor cobrado de fato depois dos rebates, bloco `seller_product_rebate` com `commission_fee_offset` / `service_fee_offset`). A importação (`src/app/api/shopee/sync/route.ts`, `liquida()`) passa a usar a líquida quando vem e a bruta senão; a sincronização regrava `fees_total` das vendas já importadas que entram na janela.
- Extrato no painel (`extratoShopee`): comissão e taxa de serviço líquidas, com "bruta − rebate da Shopee" no detalhe; desconto no Pix (`discount_pix` / `pix_discount`), `ads_voucher_discount` (Smart Voucher) e `remaining_voucher` aparecem fora da soma, só para conferência. As listas `net_*_info_list` ainda não são mostradas (formato não conferido).
- Pedidos: coluna Qtd antes de Produto; subtotal e total com o rótulo só na coluna Pedido.
- Não testado com pedidos reais.

## v2.162.0 — Painel do pedido: comissão pela regra padrão
- Na conta "Para onde foi a venda", a linha "− Comissão do marketplace" virou botão com seta (aria-expanded). Aberta, mostra a comissão pela regra padrão do marketplace (tabela pública de `taxas-publicas`, item por item: percentual da faixa + programa de frete grátis da TikTok + taxa fixa por unidade), o total padrão e a diferença para o que foi cobrado (a menos: rebate/campanha ou categoria com percentual menor no ML; a mais: outras taxas ou anúncio Premium no ML), com a nota da tabela.

## v2.163.0 — Shopee no padrão da página "Minha Renda"
- Base: artigo "Tudo sobre Minha Renda" (Centro de Educação do Vendedor Shopee BR, 24/03/2026). Desde 16/12/2025 a comissão e a taxa de serviço aparecem líquidas; a Taxa de Serviço líquida inclui a taxa de transação e a taxa por item; "Cashback de moeda absorvida do vendedor" é custo do vendedor; "Renda do pedido" é o valor a receber.
- Importação (`shopee/sync`): soma também `seller_coin_cash_back`. A taxa de transação (`seller_transaction_fee` + `credit_card_transaction_fee`) só deixa de ser somada à parte quando a taxa de serviço líquida existe e a conta venda − taxas − frete só fecha com `escrow_amount` sem ela (tolerância R$ 0,05); senão continua somada como antes.
- Extrato no painel (`extratoShopee(…, vendaTotal)`): linhas com os nomes da Minha Renda (Taxa de comissão líquida, com bruta − ajuste por participação em ação comercial; Taxa de serviço líquida, com "inclui taxa de transação" quando for o caso; Taxa de transação à parte só quando não está incluída; Cupom de desconto pago por você; Cashback de moedas pago por você; Comissão de afiliados do vendedor), "Renda do pedido" no resumo e conferência venda − taxas − frete × renda do pedido (`Extrato.conferencia`), em verde quando fecha e em amarelo com a diferença quando não fecha.
- A rota manda a soma de `sale_price` do pedido para a conferência.
- Não testado com pedidos reais.

## v2.163.1 — TikTok: texto da regra conferido com o artigo "Platform Commission Fee" (06/12/2026)
- A tabela já batia com o artigo (desde 15/07/2026: abaixo de R$ 50, 10% + R$ 4 por item; a partir de R$ 50, 6% + R$ 6; sobre o preço depois do desconto do vendedor, sem o desconto da plataforma — `agruparItens` já usa original − desconto do vendedor). A nota da TikTok em `taxas-publicas` agora diz isso por extenso.
- Painel: "Tarifa por item vendido" na regra padrão da TikTok, faixa de cima como "a partir de R$ 50,00" e, quando a TikTok cobra menos que a regra, a explicação cita o incentivo de vendedor novo (comissão zero por 60 dias, até R$ 17.000).
- O artigo não fala dos 6% do programa de frete grátis que a tabela soma nas duas faixas: ficou como estava, a confirmar com o Diego.

## v2.163.2 — Painel do pedido: regra padrão sem a nota da tabela
- A pedido do Diego, o bloco "Pela regra padrão" não mostra mais a nota geral da tabela (ex.: "Tabela por faixa de preço em vigor desde 1º/10/2026. Vendedor CPF paga R$ 3 a mais por item."): ficam só as linhas calculadas, o total e a comparação com o cobrado. A nota continua na calculadora.

## v2.164.0 — Produtos armazém: exportar planilha com os custos
- Botão "Exportar planilha" ao lado de "Importar planilha" (`src/app/dashboard/produtos/armazem/page.tsx`): baixa `produtos-armazem-AAAA-MM-DD.xlsx` com a lista da tela (busca, filtros e aba aplicados), nas mesmas colunas do modelo de importação (SKU, Nome, Custo, EAN, NCM, Estoque, CNPJ de compra), custo com 2 casas e em branco quando o produto não tem custo (ao importar de volta, célula vazia não mexe no custo).
- `exportarProdutos()` em `src/lib/planilha.ts`. O painel de importação explica o caminho: exportar, preencher a coluna Custo e importar o mesmo arquivo.

## v2.165.0 — Pedidos: aviso de pedidos sem custo explica o motivo
- Cada venda ganhou `armazem` ("sem_produto" | "sem_custo" | "com_custo"): o produto ligado à venda (`product_id`, se ainda existe) ou o produto do armazém com o mesmo SKU (sem diferenciar maiúsculas), e se ele tem custo. A carga dos pedidos agora lê `products.cost_price`.
- O aviso "Você tem N pedidos sem ter informado o custo…" diz quantos são sem o produto cadastrado no armazém, quantos têm o produto no armazém sem custo e quantos já têm custo no armazém (é só reprocessar). Cada pedido conta uma vez, pelo pior item (sem produto > sem custo > reprocessar), então as partes somam o total.

## v2.166.0 — Pedidos: cadastrar no armazém os produtos que faltam
- A situação `armazem` da venda agora usa o mesmo `IndiceSku` do servidor (sem diferenciar acento, maiúscula, espaço/hífen), com peso 1 para produto com custo.
- No aviso de pedidos sem custo, botão "Cadastrar no armazém (N SKUs)" quando há pedidos sem o produto no armazém. Abre um quadro com os SKUs distintos desses pedidos (agrupados por `chaveSku`, mais pedidos primeiro): marcar/desmarcar, nome (vem do título da venda) e custo de 1 unidade (kit: custo do kit inteiro), com quantos pedidos e unidades cada um tem. Pedidos sem SKU aparecem só como contagem (ligar o anúncio em Anúncios Marketplace).
- "Cadastrar": `products.upsert` com `store_id` = `lojaAtual()`, `onConflict: "store_id,sku"`, `ignoreDuplicates: true` (nunca sobrescreve produto existente), estoque 0. Se algum entrou com custo, roda o "Reprocessar sem custo" do período (`modo: "sem_custo_atual"`); senão só recarrega e avisa para completar o custo depois.
- Não testado com dados reais.

## v2.167.0 — Pedidos cancelados saem da conta e ganham a parte "Cancelados"
- Migração `supabase/migrations/20261223_vendas_canceladas.sql` (o Diego roda): tabela `vendas_canceladas` (cópia da venda + `cancelled_at`, `motivo`, `dados` jsonb), única por (store_id, external_id), só leitura para a loja (`loja_do_usuario()`); quem grava é o servidor.
- `src/lib/server/vendas-canceladas.ts` → `arquivarCanceladas()`: guarda as vendas do pedido cancelado e apaga de `sales` (assim saem do faturamento, custo e lucro em todas as telas, sem mexer nas 40+ consultas de `sales`). Sem a tabela não apaga nada, exceto com `apagarSemTabela` (a TikTok já apagava).
- Shopee (`shopee/sync`): pedidos `CANCELLED` da janela vão para Cancelados (data = `update_time`). `IN_CANCEL` continua como venda até virar cancelado.
- Mercado Livre (`ml/sync`, primeira página): busca `order.status=cancelled` na mesma janela (até 200 pedidos) e arquiva (data = `last_updated`).
- TikTok (`importarPedidosTT`): o que antes era só apagado (pedido cancelado ou item cancelado) agora vai para Cancelados, com motivo diferente para pedido inteiro e item.
- Tela de pedidos: lê `vendas_canceladas` do mesmo período/busca (sem a tabela, a parte não aparece) e mostra, depois da lista, "Cancelados no período · N pedidos · R$ fora da conta" recolhida; aberta, mostra pedido, loja, vendido em, cancelado em, produto, qtd, valor riscado, custo que saiu e motivo. Respeita os filtros de marketplace e loja.
- Não testado com pedidos reais.

## v2.167.1 — Extrato da TikTok: leitura mais robusta
- Caso visto pelo Diego: painel mostrava "Total cobrado no extrato R$ 0,00" e "Você recebe R$ 0,00" num pedido "já liquidado". Ajustes em `extratoTikTok`: valores lidos por `valorTT` (número, texto ou objeto `{ amount }`); o detalhe das taxas é procurado no nível mais alto que tiver um `*fee*tax*breakdown*` (pedido ou cada lançamento), com totais desse nível ou do resumo; extrato "liquidado" sem nenhum valor passa a valer como não liquidado (busca o estimado); se nada for lido, a forma da resposta (só chaves e números) vai para o log do servidor ("extrato TikTok sem valores") e o painel explica que veio sem valores.
- Importação (`extratoPedido`): extrato com receita e repasse zerados é ignorado (antes podia gravar taxa zero).

## v2.168.0 — Etiquetas do Full da Magalu (volume e produto)
- Base: arquivos reais do Diego (agendamento 260540, nota de remessa 2569 para o CD 2900 da Magalu em Araucária-PR): ZPL e PDF das etiquetas de produto e de volume.
- Volume: página `/etiqueta-zpl-magalu-para-pdf-volume` com o `ConversorZpl` genérico e `alturaSemLLmm={56}`. O ZPL de volume da Magalu só traz `^PW799` (sem `^LL`); sem a altura, o interpretador usava 152,4 mm. Nova opção `alturaSemLLmm` em `interpretarZpl` → `converterZpl` → `ConversorZpl`: a etiqueta fica 100 × 56 mm (deitada) e, como as do ML e da Shopee, é girada 90° e encaixada em pé no 100x150.
- Produto: `src/lib/etiquetas-full/inbound-magalu.ts` (`lerEtiquetasMagalu`): lê o ZPL das etiquetas de produto do agendamento; cada `^XA…^XZ` é uma unidade (o ZPL repete a mesma etiqueta nas 2 colunas do rolo de 80 mm); usa só a coluna da esquerda (x < ^PW/2); código de barras pelo `^FD` do `^BC` sem os códigos de troca (`>:`, `>5`...), COD.SELLER, vendedor (1ª linha), título (linhas entre o vendedor e o COD.SELLER), `^FH` decodificado, `^PQ` multiplica. Conferido: 20 + 32 + 32 + 10 = 94, igual à nota.
- `etiqueta-produto.ts`: marca "magalu" (`etiquetaMagalu`) no rolo 2 colunas 40 × 25 mm e no A4 de 18: vendedor em negrito, título em maiúsculas (2 linhas no rolo, 3 no A4), "COD.SELLER: …", Code 128 do FULL- alinhado à esquerda (módulo em múltiplo do ponto da impressora), "MAGALU ENTREGAS - FULL-…", agendamento · n/total e o crédito. `EtiquetaProduto.vendedor` opcional.
- `ConversorProduto marca="magalu"`: aceita .txt/.zpl/.prn (recusa PDF com mensagem), campos do nº do agendamento (opcional) e do vendedor, padrão rolo, exemplo próprio, zip "etiquetas-produto-magalu-…". Página `/etiqueta-produto-magalu-full`.
- Links da Magalu na página inicial (etiqueta de produto e de volume) e no hub `/conversor-zpl`.
- Visual conferido gerando o PDF (rolo e A4) com o ZPL real; o volume foi conferido só no interpretador (29 etiquetas de 799 × 448 pontos), o desenho no navegador não foi visto.

## v2.168.1 — Volume da Magalu sem girar
- Pedido do Diego: a etiqueta de volume da Magalu não precisa girar 90°. Nova opção `semGirar` em `converterZpl`/`ConversorZpl`: a etiqueta deitada fica como veio; no 100 × 150 ela entra no tamanho real, no alto da página (`ImagemPdf.noTopo` em `pdf.ts`), sem o aviso de tamanho; no A4 continua uma por parte da folha.
- A página `/etiqueta-zpl-magalu-para-pdf-volume` usa `<ConversorZpl alturaSemLLmm={56} semGirar />`; texto e pergunta frequente sobre girar atualizados. O conversor genérico continua girando as deitadas.
- Conferido montando o PDF no Node: página 100 × 150 mm com a etiqueta 100 × 56 mm no topo.

## v2.169.0 — Custo de envio do Mercado Livre nas calculadoras
- Fonte: tabela que o Diego passou da ajuda 40538 do Mercado Livre (consultada em 23/12/2026): MercadoLíder, reputação verde ou sem reputação, produto novo, Full/Coleta/Agências; o desconto da reputação verde já está nos valores; cobrado em todas as vendas.
- `src/lib/frete-ml.ts`: `TABELA_ENVIO_ML` (30 faixas de peso × 8 de preço), `custoEnvioMl(preco, pesoKg, rapido)` (abaixo de R$ 19 no máximo metade do preço; frete grátis rápido abaixo de R$ 79 usa a coluna de R$ 79 a 99,99; `noLimite` quando o peso cai exatamente no limite de duas faixas: a conta usa a de baixo e a tela mostra o valor da de cima, porque a página não diz) e `limitesEnvioMl`.
- `CalculadoraCanal` (aba Mercado Livre do painel e da calculadora grátis): bloco "Custo de envio do Mercado Livre" com peso e medidas, valor automático pelo preço e peso da embalagem, opção "Digitar o valor" para as exceções (Full Super, livros, categorias especiais, alimentos para animais, usados, anúncio grátis, atacado, reputação amarela ou pior) e caixa do frete grátis rápido. O preço mínimo por margem/sobra percorre as faixas de comissão + as de envio (+ o ponto onde metade do preço passa a tabela); o envio "metade do preço" entra como +50% em `feePct`. A config salva `freteManual` e `freteRapido`; config antiga com frete digitado e sem peso continua à mão.
- Peso cúbico (÷ 6000) virou só aviso de pacote volumoso: a página do ML não publica a fórmula; o custo usa o peso da embalagem. (O armazém ainda mostra "faturável", sem mudança.)
- Conferido no Node: exemplos da tabela (R$ 60 e 0,4 kg = 8,25; rápido 13,85; R$ 10 e 0,2 kg = 5,00) e o preço mínimo (custo 20, 0,4 kg, margem 15% → R$ 57,38 com envio 8,25; custo 40 → R$ 88,28 com envio 13,85).

## v2.170.0 — Volume da Magalu em 100 × 150 exato; peso considerado no envio do ML
- Pedido do Diego: a etiqueta de volume da Magalu em exatamente 100 × 150, sem girar. Novo `src/lib/zpl/magalu-volume.ts` (`volumeMagalu100x150`): reconhece o ZPL de volume da Magalu (^PW≈800, sem ^LL, um ^BC, linha ^GB, CD e tipo acima da linha, vendedor entre a linha e o código) e monta um ZPL novo de 800 × 1200 pontos em pé: CD grande, tipo, linha, vendedor, Code 128 com o mesmo dado (`>:...`, modo N) em ^BY4 centralizado pela contagem de módulos, número embaixo. Etiqueta fora desse formato passa sem mudança. `ConversorZpl volumeMagalu` aplica só no formato 100 × 150; no A4 continua a etiqueta original deitada (`semGirar`).
- Conferido: as 29 etiquetas do agendamento 260540 refeitas, desenhadas no Node (interpretador + desenho com @napi-rs/canvas) e o código de barras lido por zxing-cpp como Code128 "260540-01-29".
- Calculadora ML: o Diego confirmou que o Mercado Livre considera sempre o maior entre o peso real e o cúbico. A conta usa `pesoConta = max(peso, C × L × A ÷ 6000)` (com peso real informado); a tela mostra o peso cúbico e qual peso o ML vai considerar. Saiu o aviso de "fórmula não publicada".

## v2.170.1 — Volume da Magalu volta ao modelo original
- Pedido do Diego: voltar o modelo original da etiqueta de volume da Magalu, o de antes (v2.168.1). Saiu o `magalu-volume.ts` (etiqueta remontada em pé) e a prop `volumeMagalu` do `ConversorZpl`; a página volta a `<ConversorZpl alturaSemLLmm={56} semGirar />`: etiqueta original deitada, sem girar, 100 × 56 mm no alto da página 100 × 150 (no A4, uma por parte).

## v2.171.0 — Comissão da Shopee detalhada como na Minha Renda
- Pedido do Diego (print do pedido 261224PNBK04D5): mostrar a comissão igual à Shopee. `LinhaExtrato.sub` (novo `SubLinhaExtrato`: rotulo, valor, detalhe?, menos?) e o painel do pedido mostra as partes recuadas embaixo de cada linha, com % da venda.
- `extratoShopee`: lê `net_commission_fee_info_list` e `net_service_fee_info_list` (estrutura conferida no schema do get_escrow_detail do SDK aberto congminh1254/shopee-sdk: `rule_id`, `fee_amount` já líquido, `rule_display_name` e, na de serviço, `category`; só vendedor local BR). Taxa de comissão líquida → "Taxa de comissão bruta" (+ "Ajuste por participação em ação comercial" com sinal de menos). Taxa de serviço líquida → uma parte por regra (nome mapeado para Taxa de transação / Taxa por item vendido / Taxa de serviço adicional; nome em português passa como está), "Taxa por item vendido" com "R$ x × N itens" (a rota passa as unidades do pedido), e "Outras taxas de serviço" se a lista não fechar com o total. Sem a lista: transação + "Demais taxas de serviço" quando a transação está dentro. Regra da transação dentro: lista com transação OU a conferência com a renda do pedido.
- Log `extrato Shopee regras` (só nomes e categorias das regras) para conferir os nomes que a Shopee manda.
- Não conferido com a resposta real da API: depende do Diego abrir o pedido no painel.

## v2.171.1 — Conta de cada taxa da Shopee (preço × %)
- O Diego colou a explicação do suporte da Shopee de um pedido de R$ 44,99: comissão 44,99 × 18,6% = 8,37; taxa de serviço 7,38 = 44,99 × 1,4% (transação) + R$ 4,50 por item + 44,99 × 5% (taxa de serviço adicional da Campanha Destaque, 5% a mais nas vendas elegíveis); recebe 29,24. Bate com a tabela da Shopee (20% = 18,6% comissão + 1,4% transação, + R$ 4,50 por item até R$ 79,99).
- `SubLinhaExtrato.conta`: o painel mostra a conta no lugar da % ("R$ 44,99 × 18,6%", "R$ 4,50 × 1 item"). `contaPct` acha a % de até 2 casas que fecha o valor sobre a venda (tolerância de 1 centavo por unidade, porque a Shopee arredonda item a item); por item mostra "R$ x × N itens" também com 1 item. A taxa de serviço adicional ganha a nota "campanha da Shopee em que a loja participa, como a Campanha Destaque".

## v2.171.2 — Nomes das taxas de serviço da Shopee pelo valor
- No log real (pedidos 261224PNBK04D5 e 261224PHBJY3EX) a Shopee manda `net_service_fee_info_list` com `rule_display_name` vazio e `category` "Other Categories" em todas as regras (e a comissão também sem nome). O painel mostrava "Taxa de serviço (Other Categories)" três vezes, e a taxa por item saía como "× 10%" por coincidência (4,50 / 44,99).
- Agora cada regra sem nome é reconhecida pelo valor, na ordem: igual a seller_transaction_fee (+ cartão) → "Taxa de transação"; igual à taxa fixa da tabela da Shopee (`CANAIS` + `faixaDoPreco`) para o preço unitário de cada item × quantidade (até metade do preço; também com +R$ 3 de vendedor CPF) → "Taxa por item vendido" com "R$ x × N itens"; o resto → "Taxa de serviço adicional" (com a conta em % e a nota da campanha). A rota passa os itens (preço unitário = sale_price ÷ quantity).
- O log `extrato Shopee regras` agora mostra também o nome escolhido para cada regra.

## v2.172.0 — Motivo da taxa de serviço adicional da Shopee
- O Diego quer saber o motivo exato de cada taxa adicional. A API não manda (rule_display_name vazio, category "Other Categories"); nem a Minha Renda mostra o motivo, só "Taxa de serviço adicional" (o da Campanha Destaque veio do suporte).
- `RegraShopee.id` (rule_id). `MOTIVOS_REGRA_SHOPEE` (rule_id → motivo confirmado, começa vazio): regra conhecida mostra o motivo; sem ele, o detalhe diz que a Shopee não informa o motivo, com o nº da regra e a promoção em que o item foi vendido (escrow `items[].promotion_list[].promotion_type`, traduzido em `PROMOCOES_SHOPEE`; preço normal é ignorado) ou "o item não estava em promoção". Saiu a nota fixa "como a Campanha Destaque" (era palpite).
- Log `extrato Shopee regras` agora com rule_id, nome, categoria, nome escolhido e valor de cada regra, e as promoções dos itens. Próximo passo: ler os rule_id dos pedidos 261224PNBK04D5 e 261224PHBJY3EX e cadastrar a regra da Campanha Destaque (5%).
- Painel: o detalhe de cada parte sai numa linha própria, embaixo do nome.

## v2.173.0 — Painel de detalhes do produto no armazém
- Pedido do Diego: ao clicar no produto do armazém, mostrar informação mais detalhada. O nome do produto na tabela virou botão que abre `src/components/PainelProduto.tsx` (painel lateral, mesmo padrão do PainelPedido: diálogo, Esc fecha, foco no X).
- Conteúdo: custo un. (e desde quando), estoque (e valor em estoque), vendidos e sobra em 30 dias (cards); vendas dos últimos 30 dias por canal (un., vendas, sobra = `sales.profit`, margem), preço médio e última venda; preços e margens salvos (ML: `ml_preco` + `promo_min_margin` + promoção automática; Shopee e TikTok); composição do kit (peças × custo); custo atual, créditos e histórico (`product_costs`, 6 últimos); peso, medidas, peso cúbico, peso que o ML considera (o maior) e custo de envio do ML no preço salvo; cadastro (EAN, NCM, CNPJ de compra, data); todos os anúncios ligados com conta, situação em português, preço, sobra estimada (`analisarAnuncio`) e link.
- Vendas do produto: `sales` da mesma loja por `product_id` OU por SKU (ilike com os separadores trocados por %, depois filtrado por `chaveSku`, igual aos pedidos).

## v2.174.0 — Família no lugar de Multi-variantes (armazém)
- Pedido do Diego: tirar o tipo Multi-variantes e criar a FAMÍLIA. Tipo do produto agora é só Único ou KIT; `tipoDe` trata o antigo `tipo = "multi"` como único (sem migração: os dados ficam, a tela não mostra mais). A família usa a coluna `grupo` que já existia.
- Abas: Tudo, Único, KIT / Produto aleatório, Famílias. A aba Famílias lista cada família (pelos filtros da busca) com nº de produtos, estoque, faixa de custo e "sem custo", e ações: clicar no nome mostra os produtos dela; "Selecionar todos" marca os produtos e mostra só a família (para usar custo em massa, peso e medidas, promoção); "Renomear" e "Desfazer" (gravam `grupo` pelos ids dos produtos da loja atual, em partes de 100).
- Barra de seleção: botão "Família" com nome (sugere as existentes) para "Colocar na família" ou "Tirar da família".
- Novo produto: "Família com variantes (cor, tamanho…)" cria produtos únicos na família; kit por família ("Um kit para cada produto de uma família"). Textos de "grupo" viraram "família" (selo da linha, filtro, painel do produto). Saiu a mensagem que mandava rodar SQL (agora mensagem para o cliente).
- Calculadora: produtos antes "multi" voltam a aparecer na busca (o filtro que os escondia saiu).

## v2.175.0 — Família como pai e filhos
- O Diego aprovou: a família funciona como pai, sem virar produto a mais no armazém (sem SKU, sem estoque, sem tabela nova, sem SQL). `src/lib/familia.ts`: os dados da família são, em cada campo (custo, peso e medidas juntos, NCM, CNPJ de compra), o valor mais comum entre os filhos (`valoresDaFamilia`; null quando cada filho tem um valor). Filho com o valor da família segue; com outro, tem valor próprio.
- `src/components/PainelFamilia.tsx` (abre ao clicar no nome na aba Famílias, ou no selo "família" do painel do produto): edita os dados da família e aplica só nos filhos que seguem (sem valor comum, em todos), com confirmação; lista os filhos com "segue a família" ou cada valor próprio/vazio e o botão "usar o da família". Custo gravado como na edição da tabela (cost_price + cost_updated_at). "Ver na lista" filtra a tabela.
- Colocar produtos numa família: o que estiver vazio neles (custo zero, sem peso, sem NCM, sem CNPJ) vem da família.
- Calculadora: "Salvar também nos outros N produtos da família com o mesmo custo (e o mesmo peso, no ML)" (marcado), grava margem, preço e config em todos eles.
- Mensagens que mandavam rodar SQL (armazém e calculadora) viraram mensagem para o cliente.

## v2.176.0 — Situação de envio nos pedidos
- Pedido do Diego: identificar cada pedido entregue, despachado ou aguardando envio. Migração `supabase/migrations/20261225_status_envio.sql` (sales.envio_status, envio_detalhe, envio_em + índice) — o Diego roda no Supabase.
- `src/lib/envio.ts`: situações (aguardando, despachado, entregue, nao_entregue, devolucao, cancelado), nomes e o mapa de cada marketplace: ML pelo status/substatus do envio (`/shipments/{id}`, chamada que a sincronização já fazia para o estado e o frete do comprador: sem chamada a mais), Shopee pelo `order_status` do `get_order_detail` (INVOICE_PENDING/READY_TO_SHIP/PROCESSED → aguardando; SHIPPED → despachado; TO_CONFIRM_RECEIVE/COMPLETED → entregue; TO_RETURN → devolução; IN_CANCEL → cancelando), TikTok pelo status do pedido (AWAITING_SHIPMENT/AWAITING_COLLECTION/ON_HOLD → aguardando; IN_TRANSIT/PARTIALLY_SHIPPING → despachado; DELIVERED/COMPLETED → entregue).
- `src/lib/server/status-envio.ts` `gravarEnvio`: grava por order_number (ML também com marketplace_id nulo), em grupos; sem as colunas (SQL não rodado) não faz nada e não atrapalha a sincronização. Chamado no fim de cada página das sincronizações da Shopee e do ML e em `importarPedidosTT`.
- Pedidos: coluna "Envio" depois de UF (tabela 1820px, colgroup reescalado; colSpans 17 e 4), selo no cartão do celular, filtro "Envio" com a contagem de pedidos por situação, e no painel do pedido a situação, o passo e quando foi lido. `EtiquetaEnvio` (âmbar, azul, verde, vermelho).

## v2.176.1 — Pedidos sem o ranking de criadores; marketplaces abaixo dos números
- Pedido do Diego: tirar o "Ranking de criadores" da tela de Pedidos (o ranking e os botões de identificar criador já existem em Afiliados TikTok, com `useIdentificarCriadores`) e levar a faixa dos marketplaces (`FaixaMarketplaces`) para baixo dos números (cards de resumo e pizza). Saíram também o estado/memos que só o ranking usava (ranking, pendentesCriador, diasCriador, lojasTikTok) e os imports.

## v2.176.2 — Resumo do período mais compacto e com cor (Pedidos)
- Pedido do Diego: diminuir os números do topo e usar mais cores. Os 9 cards grandes + a pizza viraram `ResumoPeriodo`: um card com os 4 números (Pedidos, Faturamento, Sobrou/Prejuízo, Margem/ROI) em linha, cada um com ícone em chip colorido (azul, índigo, verde ou vermelho, âmbar), e "Onde o faturamento foi gasto" como barra empilhada (2px entre as partes) + legenda com valor e % de cada parte. O frete pago pelo comprador aparece como informativo, fora da conta.
- Cores das partes (ordem da barra): custo #f47230, taxa #257de0, frete #ee7fac, impostos #f2a600, sobrou #00b894 — paleta categórica padrão do skill de gráficos, reordenada e validada com `validate_palette.js` (passou CVD e visão normal nos vizinhos; contraste < 3:1 compensado pela legenda com nome e valor).
- Saíram `Resumo`, `Pizza` e `pDe` (sem uso).

## v2.176.3 — Situação de envio menor na tabela
- Pedido do Diego: status de envio pequeno na tela de Pedidos. `EtiquetaEnvio` na tabela: 10px, bolinha da cor + nome curto, altura de 18px; sem informação vira "—". No painel do pedido continua o nome inteiro. Coluna Envio de 5% para 3,8% (a diferença foi para Produto).

## v2.177.0 — Mercado Livre: frete do comprador no imposto e leitura da nota fiscal
- Pedido do Diego: no ML, considerar o frete pago pelo cliente e outros acréscimos da nota fiscal, e ver se dá para ler a NF.
- Imposto (sync ML): o ML manda colocar na NF o frete pago pelo comprador (o "receiver" de /shipments/{id}/costs), então ele entra na base do imposto. O dinheiro dele vai para o envio (não fica com o vendedor): `calcularLucro(preco + freteComp, { ..., frete: freteVenda + freteComp })` — só o imposto sobe (no Simples, alíquota × frete). Vale para vendas não congeladas, depois de Reprocessar pedidos. Textos do painel e do resumo dizem que no ML ele entra no imposto.
- Leitura da NF (`src/lib/server/nota-fiscal-ml.ts`, rota `POST /api/vendas/nota-fiscal`, seção "Nota fiscal" no painel do pedido do ML, busca ao abrir, cache de 10 min): 1) emissor do ML: `/users/{vendedor}/invoices/orders/{pedido}` e, se não achar, `/users/{vendedor}/invoices/shipments/{envio}` → `xml_location` (só se for da api.mercadolibre.com) ou `/users/{vendedor}/invoices/documents/xml/{id}/authorized`; 2) XML anexado na venda: `/packs/{pack ou pedido}/fiscal_documents` → arquivo XML. `src/lib/nota-fiscal.ts` lê o XML (ICMSTot: vProd, vFrete, vSeg, vDesc, vOutro, vIPI, vST, vNF e impostos destacados; nº, série, chave, emissão). Sem nota: mensagem para o cliente e log "nota fiscal ML sem XML" com os status de cada tentativa.
- Endpoints do emissor por pedido/envio deduzidos da documentação ("três formas": invoice_id, pedido, envio): não conferido com resposta real. Próximo passo, se a leitura funcionar: usar vNF/vOutro da nota na base do imposto.

## v2.177.1 — Frete do comprador no imposto só a partir de 1º/01/2027
- Pedido do Diego: o frete pago pelo comprador entra na base do imposto do ML só nas vendas a partir de 1º de janeiro (de 2027, quando o ML passa a conferir o total da NF com o valor pago). `INICIO_FRETE_NA_NOTA_ML` e `freteNaNotaML(data)` em `src/lib/nota-fiscal.ts` (meia-noite de Brasília, comparando o instante). Sync do ML, texto do painel do pedido e do resumo seguem a data; vendas antes disso ficam como eram (frete do comprador só informativo).

## v2.177.2 — Nota fiscal lida ao abrir o pedido; envio sem borda
- Diego não achava onde aparecia a leitura da NF: a seção "Nota fiscal" (só ML) ficava fechada e só buscava ao clicar. Agora busca ao abrir o painel do pedido (mesma rota e cache de 10 min) e a linha fechada já diz "Nota nº X lida" + total, ou "Nota não encontrada" / "Conta desconectada" / "Não deu para ler agora" (`RESUMO_NOTA`); o motivo completo e os valores aparecem ao abrir.
- `EtiquetaEnvio`: tirada a borda colorida (ring) da situação de envio, na tabela e no painel; fica o fundo claro e a bolinha da cor.

## v2.177.3 — Nota fiscal como linha antes do imposto
- Pedido do Diego: a nota fiscal na conta do pedido, antes do imposto, para saber que a leitura foi feita. A seção separada saiu; agora é a linha "Nota fiscal" em "Para onde foi a venda" (`linhaNota`, `id: "nota"`, só ML), entre "= Repasse do marketplace" e "− Impostos". Mostra "Lendo a nota…", "✓ Lida, nº X" + total da nota, ou o motivo curto (`RESUMO_NOTA`); abre os detalhes como a linha da comissão (`blocoNota`).
- Texto de "outras despesas" corrigido: elas entram na base do imposto da nota, mas ainda não no imposto calculado pelo sistema.

## v2.177.4 — Coluna "NF" na tabela de pedidos; nota de volta depois da comissão
- Diego: a nota fiscal deve aparecer na tabela, entre "Frete compr." e "Impostos", e no pedido aberto no fim, depois da "Comissão em detalhe" (o "antes de imposto" era da tabela). A linha dentro de "Para onde foi a venda" (v2.177.3) saiu; a seção `secaoNota` (só ML) fica depois da comissão, lê ao abrir e diz na linha fechada "✓ Lida, nº X" + total ou o motivo curto.
- Migração `supabase/migrations/20261226_nota_fiscal_vendas.sql`: sales.nf_status (lida | sem_nota), nf_numero, nf_total, nf_em. Diego roda no SQL Editor. Sem as colunas, a leitura funciona mas não fica guardada (lê de novo a cada visita).
- Rota `POST /api/vendas/nota-fiscal`: além de `{ sale_ids }` (um pedido), aceita `{ pedidos: { chave, ids }[] }` (até 25, 4 por vez, para de começar novas leituras aos 40 s; maxDuration 60) e responde `{ resultados: { chave, r }[] }`. As duas formas gravam o resultado nas vendas (`gravarNota`; erros não são gravados).
- Pedidos: coluna "NF" (46px; tabela 1866px; colSpan 18). `SinalNota`: ✓ verde (lida, Tip com número e total), ponto âmbar (o ML não tem a nota), "…" lendo, "—" outros marketplaces ou erro. A página lê sozinha os pedidos do ML da página sem leitura guardada (e "sem nota" com mais de 6 h), uma vez por visita, e passa as notas lidas ao painel (`guardarNotaLida`) para ele abrir sem buscar de novo; o painel avisa a tabela (`onNota`).
- Não conferido com pedido real: endpoints da NF do ML ainda deduzidos da documentação.

## v2.177.5 — Cabeçalhos "Envio" e "NF" presos no topo; célula da NF no total
- Diego: "o envio e a nf não estão congelados". Os `<th>` de Envio e NF eram simples; agora têm as mesmas classes do `cab()` (sticky z-20 bg-white, top 0, sombra).
- A linha "Total do período" (tfoot) não tinha a célula da coluna NF (v2.177.4): os totais depois do frete do comprador ficavam uma coluna para a esquerda. Célula vazia adicionada.

## v2.178.0 — Nota fiscal da Shopee; teste da nota nos pedidos normais da TikTok
- Shopee: o detalhe do pedido (`get_order_detail`) traz `invoice_data` (number, series_number, access_key, issue_date, total_value, products_total_value), a nota que o vendedor enviou para a Shopee. Sem XML: frete, despesas e impostos não vêm separados (`NotaFiscal.resumida`, origem "shopee"). Campos tirados de uma biblioteca que espelha a API (documentação oficial não aberta): não conferido com pedido real.
  - `notaDaShopee(inv)` em `src/lib/nota-fiscal.ts`: undefined = a Shopee não mandou o campo (não grava nada); null = sem nota; senão o resumo.
  - Sincronização: `invoice_data` entra em `response_optional_fields` (sem chamada a mais) e `gravarNotasPorPedido` grava por order_number ("sem nota" não apaga nota lida). Log "nota fiscal Shopee (sincronização)" com contagens (pedidos, com_o_campo, com_nota).
  - Painel/tabela: `notaFiscalShopee(storeId, shopId, orderSn)` (`src/lib/server/nota-fiscal-shopee.ts`) na rota `/api/vendas/nota-fiscal`; sem o campo, loga só os nomes dos campos ("nota fiscal Shopee sem o campo invoice_data"). Seção "Nota fiscal" e coluna NF valem para ML e Shopee; na Shopee, a diferença entre total e produtos aparece como "Frete e outros valores" e um aviso explica o resumo.
- Gravação compartilhada em `src/lib/server/nota-vendas.ts` (`gravarNotaVendas` por ids, `gravarNotasPorPedido` por pedido).
- TikTok: botão "Testar nota dos pedidos (TikTok)" no menu Diagnóstico da tela de pedidos (`tipo: "pedidos"` na sonda `/api/tiktok/pedidos/amostra-sonda`): examina os 3 pedidos normais mais recentes já enviados (pedido + pacote) atrás de campos de nota. A sonda agora mascara CPF, CNPJ e números longos (chave de acesso) e mostra só os 4 últimos dígitos.

## v2.179.0 — PDF da nota (Mercado Livre) e nome do cliente
- PDF: botão "Baixar PDF da nota" na seção "Nota fiscal" do pedido aberto (só ML). Rota `POST /api/vendas/nota-fiscal/pdf` { sale_ids } → `pdfNotaML` (`src/lib/server/nota-fiscal-ml.ts`) devolve o DANFE que o próprio ML guarda: 1) emissor do ML (`danfe_location` da invoice, se for caminho da API, e `/users/{v}/invoices/documents/pdf/{id}` e `/…/{id}/authorized`); 2) PDF em `/packs/{pack}/fiscal_documents` (o anexado pelo vendedor ou o que o ML gera quando só o XML é anexado). Só aceita bytes que começam com %PDF; sem achar, loga "nota fiscal ML sem PDF" com o status de cada tentativa. Caminhos do PDF do emissor deduzidos (não conferidos com pedido real). Cliente baixa com `apiArquivo` (`src/lib/supabase/client.ts`).
- Shopee: a integração não entrega o arquivo da nota; o painel e a rota dizem onde baixar (emissor de notas ou Central do Vendedor).
- XML do ML: o local do XML agora também é lido em `attributes.xml_location` (a resposta da invoice pode trazer ali).
- Nome do cliente: coluna `sales.cliente_nome` (migração `supabase/migrations/20261226_cliente_nome.sql`). Só o nome (LGPD: documento, endereço e contato do comprador não são guardados nem logados).
  - Da nota: `NotaFiscal.destinatario` (`dest/xNome` do XML); `gravarNotaVendas` grava o destinatário como cliente (vale mais; update separado para não perder a nota sem a coluna).
  - Das sincronizações: `gravarClientes` (`src/lib/server/nota-vendas.ts`) só preenche venda sem nome. ML: `buyer.first_name + last_name` ou `nickname`; Shopee: `recipient_address.name` ou `buyer_username` (pedido com `buyer_username` em `response_optional_fields`); TikTok: `recipient_address.name` (ou first/last). Nome mascarado (com *) é ignorado (`nomeLegivel`).
  - Tela: embaixo do número do pedido na tabela (tooltip "Cliente: …") e "Cliente: …" no topo do painel (o da nota lida, senão o guardado).

## v2.180.0 — Calculadora: aba "Todos de uma vez" com PDF e fotos do anúncio
- Só a calculadora logada (`/dashboard/calculadora`): nova aba "Todos de uma vez" (`src/components/CalculadoraTodos.tsx`, também por `?canal=todos`). A calculadora grátis não mudou de comportamento.
- Conta de cada canal tirada de dentro do `CalculadoraCanal` para `src/lib/conta-canal.ts` (`CFG_CANAL`, `contaCanal`: taxas pela faixa, envio do ML, entrada, limites, precoMinimo, precoParaSobra). O `CalculadoraCanal` (logada e grátis) usa a mesma conta; testado: margem exata de 15% nos três canais.
- Aba "Todos": produto do armazém (custo, kit, peso, medidas e os ajustes salvos na aba de cada canal: ads, afiliado, frete grátis do TikTok, CPF da Shopee, comissão e envio do ML, imposto, custo extra) ou digitado. "Mesma margem em todos" (preço de cada um) ou "Mesmo preço em todos" (margem de cada um). Linhas: ML, Shopee, TikTok (conta do canal) e os outros da tabela `marketplaces` (comissão + % extra + taxa fixa, frete digitado). Destaque: menor preço / maior margem. Checkbox por linha para o PDF.
- PDF: `src/lib/pdf-margens.ts` (jsPDF ^4.2.1, carregado só ao exportar; fontes padrão Latin-1, então travessão vira hífen). Empresa no topo (nome da empresa padrão em `companies`, editável), produto, SKU, resumo, meta, até 4 fotos, tabela (preço, comissão e tarifas, envio, afiliado e ads, imposto, custo, sobra, margem) e notas. Conferido renderizando o PDF de teste.
- Fotos: `POST /api/calculadora/fotos` { url } → URLs (`src/lib/server/fotos-anuncio.ts`): ML pela API (anúncio, `wid=` do catálogo ou `/p/` produto), Shopee e TikTok pela API só se a loja do link estiver conectada, senão `og:image` da página. `POST /api/calculadora/foto` { url } → a imagem (até 4 MB, sem SVG). Segurança contra SSRF: só https, hosts de marketplace e CDNs de imagem conhecidos, sem usuário/porta, redirecionamentos seguidos à mão só entre hosts permitidos; links curtos (meli.la, mercadolivre.com/sec, s.shopee.com.br, shp.ee, amzn.to, vt/vm.tiktok.com) resolvidos antes. No navegador, cada foto vira JPEG de até 1000 px (`paraJpeg`); também dá para enviar do computador. Permissão: aba "calculadora".

## v2.180.1 — "Todos de uma vez": ads e afiliado à vista; sem Americanas
- Diego: faltavam o ads e o afiliado, e a Americanas não foi pedida. A aba agora tem só Mercado Livre, Shopee e TikTok Shop (saíram os outros marketplaces da tabela `marketplaces` e o frete deles).
- Novo bloco "Ads e afiliado" (à vista, antes do resultado): por marketplace, liga/desliga ads, ROAS e ACOS ligados (ACOS = 100 ÷ ROAS) e afiliado %. Valores de partida e os salvos no produto como na aba de cada canal (Shopee com ads ligado, ROAS 10; TikTok afiliado 8% sem ads). O bloco recolhido ficou só com comissão, envio e tarifas.
- Tabela e PDF: "Afiliado" e "Ads" em colunas separadas (`LinhaPdf.afiliado` e `LinhaPdf.ads`). No PDF, os valores saem sem "R$" nas células ("Valores em reais (R$) por venda" em cima da tabela) para caber 10 colunas; conferido com preço acima de R$ 1.000.
- Fotos: Americanas tirada da lista de sites e da mensagem.
