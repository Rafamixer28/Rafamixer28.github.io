# Rosany Home & Beauty

Loja pública com pedido manual pelo WhatsApp e painel administrativo privado. A vitrine nunca recebe unidades, validade ou preço. A disponibilidade vem do banco D1 e exibe somente produtos com estoque maior que zero.

## Estrutura

- `index.html`, `styles.css`, `app.js`: vitrine responsiva, modo escuro como padrão, configurações, QR Pix, busca e hierarquia Marca → Produto → Linha → Fragrância.
- `functions/api/catalog.js`: consulta pública que filtra itens sem estoque e omite campos internos.
- `cloudflare-admin/`: Worker do painel, editor de estoque/produtos, banco D1 e migrações.
- `site-config.js`: URL do painel protegido, preenchida depois do primeiro deploy do Worker.
- `scripts/build-cloudflare-site.mjs`: monta `dist/` com apenas os arquivos públicos; `catalogo.json` e dados de estoque não são enviados à vitrine.
- `scripts/generate-cloudflare-seed.py`: recria a migração inicial a partir do catálogo de produtos existente, sem preço e com unidades zeradas.
- `logo.png`, `capa.png`, `pix.png`, `Imagens/`: identidade, capa, Pix e fotos/ilustrações públicas.

## Segurança e dados

O login usa Google via Cloudflare Access, com política que permite somente o endereço do administrador. Em cada requisição, o Worker valida a assinatura do token Access, o emissor, o Audience Tag, o prazo e o e-mail permitido antes de entregar o painel ou aceitar alterações. Nenhuma senha é incluída no JavaScript público.

Unidades, validade, quantidade de embalagem e outros campos do estoque ficam em D1 e só são retornados pelo endpoint protegido. A vitrine recebe marca, produto, linha, fragrância, detalhe, categoria e caminho da imagem apenas para itens com unidades disponíveis.

O `CAE.html` anexado tem `INITIAL_DATA` vazio e salva em `localStorage`; portanto, não trouxe unidades nem validades para esta instalação. A migração inicial cadastra os 364 produtos com estoque zero. Use **Importar planilha** no painel para carregar o arquivo de estoque; a coluna Preço é ignorada. O importador também aceita planilhas antigas do CAE, mantendo a imagem quando ela não existir na planilha.

O painel aceita imagens JPG, PNG e WebP de até 8 MB. Para incluí-las no repositório sem expor um token no navegador, o Worker usa um Fine-grained Personal Access Token do GitHub guardado como segredo. O commit da imagem dispara uma nova publicação do Pages.

## Publicar gratuitamente no Cloudflare

Os limites gratuitos atuais são suficientes para um catálogo pequeno, dentro das cotas: Workers/Pages Functions têm limite diário, D1 tem cotas de leitura, gravação e armazenamento, e Cloudflare Access oferece plano gratuito para equipes pequenas. Se as cotas forem ultrapassadas, operações podem falhar ou exigir mudança de plano. Consulte [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) e [Access](https://www.cloudflare.com/plans/zero-trust-services/).

1. Instale Node.js LTS e Python 3 no computador. Crie uma conta gratuita Cloudflare e conecte o repositório GitHub `Rafamixer28/Rafamixer28.github.io` a um projeto **Pages**. Configure build command `npm run build` e diretório de saída `dist`. Isso transfere a publicação da vitrine do GitHub Pages para o Cloudflare Pages; o mesmo repositório continua sendo a fonte do site.
2. No terminal do projeto, execute `npm install` e crie um banco D1 chamado `rosany-stock` pelo painel Cloudflare ou com `npx wrangler d1 create rosany-stock`. Copie o `database_id` gerado para `database_id` nos arquivos `wrangler.toml` da raiz e `cloudflare-admin/wrangler.toml`.
3. Gere/aplique as migrações no banco remoto:

   ```powershell
   python scripts/generate_cloudflare_seed.py
   npm run migrate:remote
   ```

   A migração cria os 364 registros sem preço e inicia unidades em zero. Nenhum item aparecerá na vitrine até que o estoque real seja importado ou editado.

4. Publique o Pages. Anote a URL `https://<projeto>.pages.dev` e coloque-a em `PUBLIC_SITE_URL` no `cloudflare-admin/wrangler.toml`.
5. Configure Google no Cloudflare Zero Trust → **Settings/Integrations → Identity providers**. Crie um OAuth client do tipo Web no Google Cloud; use `https://<equipe>.cloudflareaccess.com` como origem JavaScript autorizada e `https://<equipe>.cloudflareaccess.com/cdn-cgi/access/callback` como URI de redirecionamento. Guarde o Client Secret somente no painel Cloudflare, nunca no repositório. O Google pode ser usado sem conta Workspace.
6. Preencha `ADMIN_EMAIL` em `cloudflare-admin/wrangler.toml` com o e-mail da conta Google autorizada e `ACCESS_TEAM_DOMAIN` com o domínio da equipe, no formato `https://<equipe>.cloudflareaccess.com`. Publique o Worker:

   ```powershell
   npm run deploy:admin
   ```

7. No Cloudflare Zero Trust, proteja o Worker `rosany-admin` com Access e crie política **Allow** somente para o e-mail autorizado; escolha Google como provedor. Copie o **Application Audience (AUD) Tag** e preencha `ACCESS_AUD` em `cloudflare-admin/wrangler.toml`; publique o Worker novamente. O código valida a assinatura do token no servidor e recusa qualquer e-mail diferente de `ADMIN_EMAIL`.
8. Crie um Fine-grained Personal Access Token limitado ao repositório `Rafamixer28.github.io`, com `Contents: Read and write`. Configure-o sem colocá-lo em arquivo:

   ```powershell
   npx wrangler secret put GITHUB_TOKEN --config cloudflare-admin/wrangler.toml
   ```

   Cole o token no prompt privado do Wrangler. Não o envie pelo chat nem grave no projeto.

9. Depois de publicar o Worker, configure `window.ROSANY_ADMIN_URL` em `site-config.js` com a URL do painel, por exemplo `https://rosany-admin.<sua-conta>.workers.dev/admin`, e envie a alteração ao GitHub para reconstruir o Pages.
10. No site, abra **Configurações** e toque três vezes no ícone “R” para entrar. O Cloudflare Access encaminha ao login Google. Importe a planilha com estoque ou ajuste os produtos no painel.

11. Abra a URL `pages.dev` publicada e confirme o catálogo e o painel. Depois, se não for mais usar o endereço `github.io`, desative a publicação do GitHub Pages nas configurações do repositório. Se tiver domínio próprio, aponte o DNS para o Cloudflare Pages.

O ícone “R” é apenas um atalho discreto; a segurança não depende dele. Os endpoints administrativos exigem a identidade autorizada em todas as requisições.

## Atualizar e pré-visualizar

Edite a vitrine e faça `git push`; o Cloudflare Pages publica automaticamente. Imagens enviadas pelo painel entram em `Imagens/uploads/` e também acionam uma publicação. Para pré-visualizar localmente, configure o D1 local e use `npx wrangler pages dev dist`; abrir `index.html` diretamente não carrega funções nem banco.

As fontes das fotos estão em [`Imagens/creditos.md`](Imagens/creditos.md).

## Acesso pelo APK Android

O login Google bloqueia autenticação dentro de WebViews embutidas. Para administrar pelo APK, configure o app para abrir o endereço `rosany-admin...workers.dev` no Chrome Custom Tab (ou no navegador externo); no iOS, use `SFSafariViewController` ou o navegador. Uma página web não consegue converter sozinha uma WebView nativa em Custom Tab. O catálogo público continua funcionando dentro do APK.
