# Rosany Home & Beauty

Vitrine pública com pedidos manuais pelo WhatsApp e um painel administrativo privado. A vitrine mostra somente produtos com unidades disponíveis; não recebe nem mostra unidades, validade ou preço.

## Estrutura

- `index.html`, `styles.css`, `app.js`: vitrine responsiva, tema escuro como padrão, configurações, QR Pix, busca e hierarquia Marca → Produto → Linha → Fragrância.
- `worker.js`: API pública do catálogo e encaminhamento dos arquivos estáticos do site.
- `wrangler.toml`: configuração do Worker `rosanyhomebeauty`, dos arquivos em `dist/` e do banco D1.
- `cloudflare-admin/`: Worker privado de administração, edição de estoque/produtos, upload de imagens e migrações D1.
- `site-config.js`: URL do painel protegido, preenchida após publicar o Worker administrativo.
- `scripts/build-cloudflare-site.mjs`: monta `dist/` só com arquivos públicos; não copia o catálogo-fonte nem as migrações.
- `scripts/generate_cloudflare_seed.py`: gera o seed inicial a partir do catálogo, sem preço e com unidades zeradas.

## Segurança e dados

O Worker público consulta D1 e retorna somente marca, produto, linha, fragrância, detalhes, categoria e imagem dos itens com unidades positivas. Unidades e validade ficam no D1 e só são retornadas pelo Worker administrativo após a validação do token assinado do Cloudflare Access e do e-mail Google autorizado.

O login administrativo usa Google via Cloudflare Access; não há senha no JavaScript público. A conta Google do Access pode ser diferente da conta que administra os builds no Cloudflare.

O `CAE.html` anexado tem `INITIAL_DATA` vazio e salva em `localStorage`; a planilha atual não contém unidades nem validades. Assim, os 364 registros iniciais começam com estoque zero e nada aparece na vitrine até que o estoque real seja importado ou editado no painel. O importador ignora a coluna Preço.

Imagens enviadas pelo painel são gravadas em `Imagens/uploads/` no repositório por meio de um Fine-grained Personal Access Token do GitHub guardado como segredo no Worker administrativo.

## Publicar no Worker Cloudflare existente

O projeto que já aparece no painel é um **Worker** chamado `rosanyhomebeauty`, não um projeto Pages. Por isso, o comando correto é `wrangler deploy`; `wrangler pages deploy` falha porque não existe um projeto Pages com esse nome.

1. Instale Node.js LTS e Python 3. O banco D1 `rosanydb` já está configurado nos dois arquivos `wrangler.toml` com o mesmo ID. Confirme no painel Cloudflare que o UUID corresponde ao banco da conta.
2. No terminal do projeto, instale dependências e aplique as migrações:

   ```powershell
   npm install
   python scripts/generate_cloudflare_seed.py
   npm run migrate:remote
   ```

   A migração cria os 364 produtos com unidades zero. Importe o estoque real pelo painel para que os itens apareçam ao público.

3. No Worker `rosanyhomebeauty`, em **Settings → Builds**, configure:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Root directory: `/`

   O build gera `dist/`; o deploy publica esse diretório como Worker Static Assets e carrega a API `/api/catalog` pelo `worker.js`.

4. Em **Settings → Builds → API token**, substitua qualquer token inválido/pertencente a ex-membro. Use **Create new token** nessa própria tela para gerar um token de build válido para o Worker. Um token Pages não substitui o token de deploy do Worker.
5. O endereço do catálogo já está definido como `https://rosanyhomebeauty.rafamixer28.workers.dev`. O painel administrativo usa o Worker `alternative`, no endereço `https://alternative.rafamixer28.workers.dev/admin`.
6. Configure Google no Cloudflare Zero Trust → **Settings/Integrations → Identity providers**. Crie no Google Cloud um OAuth client do tipo Web, usando `https://<equipe>.cloudflareaccess.com` como origem autorizada e `https://<equipe>.cloudflareaccess.com/cdn-cgi/access/callback` como URI de redirecionamento. O Google pode ser usado sem conta Workspace. Guarde o Client Secret somente no painel Cloudflare. Consulte o [guia oficial de Google como Identity Provider](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/).
7. Publique o painel para substituir o Worker de exemplo “Hello World!” pelo código administrativo. Pelo terminal na pasta do projeto, use:

   ```powershell
   npm run deploy:admin
   ```

   Para publicar automaticamente pelo Cloudflare Workers Builds, configure o Worker `alternative` com o mesmo repositório e branch `main`, diretório raiz `/cloudflare-admin`, comando de build vazio e comando de deploy `npx wrangler deploy`. Use um API token de Builds válido para esse Worker. O `package.json` dentro dessa pasta instala `jose` e Wrangler.

8. Proteja o Worker `alternative` com Cloudflare Access. Adicione uma política **Allow** somente para o e-mail Google da administradora e habilite Google como método de login. Para o APK, habilite também **One-time PIN** como alternativa; o código temporário chega ao mesmo e-mail autorizado. Google e PIN podem coexistir no Access. Veja [Google](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/) e [One-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/).
9. Em **Settings → Variables and Secrets** do Worker `alternative`, configure as variáveis `ADMIN_EMAIL` (e-mail autorizado), `ACCESS_TEAM_DOMAIN` (`https://<equipe>.cloudflareaccess.com`) e `ACCESS_AUD` (Application Audience Tag da aplicação Access). `keep_vars = true` mantém essas variáveis do painel quando o Worker for publicado novamente.
10. Crie um Fine-grained Personal Access Token do GitHub limitado ao repositório `Rafamixer28.github.io`, com `Contents: Read and write`. Configure-o como segredo do Worker administrativo:

   ```powershell
   npx wrangler secret put GITHUB_TOKEN --config cloudflare-admin/wrangler.toml
   ```

11. Aplique as migrações D1 no banco remoto se ainda não fez isso (`npm run migrate:remote`). Depois, configure o estoque pelo painel.
12. A URL do painel já está em `site-config.js`. Publique o site principal para que o botão “R” abra o painel. No cabeçalho do painel, **Voltar ao catálogo** retorna à vitrine.

O build do site principal continua usando a configuração da raiz, `npm run build` e `npx wrangler deploy`; ele publica o Worker `rosanyhomebeauty`. O painel é outro Worker, `alternative`, com configuração em `cloudflare-admin/wrangler.toml`.

O ícone “R” nas configurações é só um atalho discreto; cada acesso administrativo continua protegido no servidor. Para atualizar o site, faça push na branch `main`; o Cloudflare executará build e deploy com os comandos acima.

## Custos e limites

O plano gratuito tem cotas de Worker, D1 e Cloudflare Access adequadas para um catálogo pequeno, enquanto usadas dentro dos limites publicados. Workers Free permite até 100 mil requisições por dia; D1 Free tem limites diários de leitura e gravação. Consulte [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) e [Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/).

## Acesso pelo APK Android

O Google bloqueia autenticação OAuth dentro de WebViews embutidas. Para entrar com Google pelo APK, o aplicativo precisa abrir o painel no Chrome Custom Tab ou navegador do sistema. Se o APK mantiver o painel em uma WebView, habilite **One-time PIN** no Cloudflare Access: a administradora informa o e-mail autorizado, recebe um código de uso único e o digita na própria WebView. Não há senha fixa no site; o Worker também valida a identidade autorizada no servidor.

As fontes das fotos estão em [`Imagens/creditos.md`](Imagens/creditos.md).
