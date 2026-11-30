# Segurança — Diego Rezende Digital

Última revisão: 29/11/2026 (simulação de ataque feita pelo código, sem mexer em dados reais).

## O que já estava bom
- Todas as rotas do painel exigem login (`userFromRequest`) e as abas conferem permissão (`exigirAba`, `apenasMaster`).
- Toda consulta de loja/conexão é filtrada pela loja do usuário logado (não dá para pedir dados de outra loja trocando o `shop_id`).
- Tokens do Mercado Livre, Shopee e TikTok ficam em tabelas com RLS ligado e **sem nenhuma política**: o navegador não consegue lê-las, só o servidor.
- Todas as 27 tabelas têm RLS ligado. Funções internas do banco não são executáveis por visitante anônimo.
- Webhooks da TikTok, Stripe e o worker interno conferem assinatura (HMAC, comparação em tempo constante; Stripe com janela de 5 min).
- Rotas de cron só rodam com `CRON_SECRET`.
- OAuth (ML, Shopee, TikTok): `state` assinado, expira em 10 min; ML usa PKCE.
- Senha master com hash scrypt + sal; sem `dangerouslySetInnerHTML`/`eval`; nenhum segredo no código ou no histórico.

## Brechas encontradas e o que foi feito (v2.111.0)
| Gravidade | Brecha | Situação |
|---|---|---|
| Alta | `/api/ml/notificacoes` aceitava aviso sem `application_id`. Quem soubesse o ID de um vendedor podia disparar processamento da conta dele e fazer o servidor ler qualquer caminho da API do ML com o token da conta. | **Corrigido**: exige `application_id` do nosso app; só aceita caminhos `/seller-promotions/`; formato e tamanho do `resource` validados; segredo opcional `ML_NOTIF_SECRET` (ver abaixo). |
| Média | Sem cabeçalhos de segurança (clickjacking, sniffing, HSTS). | **Corrigido** em `next.config.js`: X-Frame-Options, nosniff, Referrer-Policy, HSTS, Permissions-Policy e CSP mínima (frame-ancestors, base-uri, object-src, form-action). |
| Média | Senha master aceitava 6 caracteres e o freio de 1,5 s não vale para tentativas em paralelo. | **Parcial**: mínimo agora é 8. Falta bloqueio por número de erros (precisa de coluna nova no banco). |
| Baixa | Links de e-mail de convite usavam o cabeçalho `Origin`/`Host` sem validar. | **Corrigido**: só o site oficial ou `*.vercel.app`. |
| Baixa | Dependência `xlsx 0.18.5` tem falhas conhecidas (prototype pollution / ReDoS) ao ler planilhas de origem não confiável. É usada em `src/lib/planilha.ts` (importação de planilhas), então **não pode ser removida**. | **Pendente**: trocar por uma versão corrigida (SheetJS, fora do npm) ou por outra biblioteca; enquanto isso, só importar planilhas próprias. |

## Ainda pendente (precisa de você)
1. **Supabase**: a conexão que uso mostra o projeto como `INACTIVE`, então não consegui ler o Security Advisor ao vivo. Abra Supabase → Advisors → Security e confirme que não há alertas. Ative "Leaked password protection" e a exigência de e-mail confirmado em Authentication.
2. **Segredo extra no webhook do ML (opcional, recomendado)**: crie `ML_NOTIF_SECRET` na Vercel e cadastre no DevCenter a URL `.../api/ml/notificacoes?k=<o mesmo segredo>`.
3. **Limite de requisições**: `/api/stripe/checkout` e `/api/stripe/sessao` são públicos e sem limite. Ative regras de Rate Limit no Firewall da Vercel (ex.: 10 req/min por IP nessas rotas e em `/login`).
4. **2 fatores (MFA)** em: Supabase, Vercel, GitHub, Stripe, Partner Center da TikTok, DevCenter do ML, Shopee Open Platform.
5. **Arquivo `package-lock.json`** não existe no repositório: cada build pode puxar versões novas. Gere e versione o lock (`npm install` na sua máquina e commit).
6. **Rotação de chaves**: se alguma chave (service_role, TikTok, Stripe, ML) foi colada em chat, e-mail ou print, troque-a.
7. **Bloqueio de tentativas da senha master** (contador de erros no banco): me peça que eu monto a migração.

## Regras para o código novo
- Rota nova: começa com `userFromRequest` + `exigirAba`; consulta sempre filtrada por `user.id` (loja).
- Webhook ou rota pública: assinatura ou segredo obrigatório; nunca confiar em campo opcional.
- Nunca devolver `e.message` cru de banco/API para o navegador em rota pública.
- Tabela nova: `enable row level security`; tokens e segredos sem política.
