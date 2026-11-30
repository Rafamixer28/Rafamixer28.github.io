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

1. Instale Node.js LTS e Python 3. No Cloudflare, crie o banco D1 `rosany-stock` se ainda não existir. Copie o `database_id` real para os dois arquivos `wrangler.toml` (raiz e `cloudflare-admin/`). Não publique com o texto placeholder.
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
5. Depois do primeiro deploy, anote o endereço `https://rosanyhomebeauty.<sua-conta>.workers.dev` para configurar `PUBLIC_SITE_URL` em `cloudflare-admin/wrangler.toml`.
6. Configure Google no Cloudflare Zero Trust → **Settings/Integrations → Identity providers**. Crie um OAuth client Web no Google Cloud, usando `https://<equipe>.cloudflareaccess.com` como origem autorizada e `https://<equipe>.cloudflareaccess.com/cdn-cgi/access/callback` como URI de redirecionamento. O Google pode ser usado sem conta Workspace. Guarde o Client Secret somente no painel Cloudflare.
7. Preencha `ADMIN_EMAIL` com o e-mail Google autorizado e `ACCESS_TEAM_DOMAIN` com o domínio da equipe. Publique o painel:

   ```powershell
   npm run deploy:admin
   ```

8. Proteja o Worker `rosany-admin` com Cloudflare Access e uma política Allow somente para esse e-mail. Copie o **Application Audience (AUD) Tag** para `ACCESS_AUD` e publique o Worker novamente.
9. Crie um Fine-grained Personal Access Token do GitHub limitado ao repositório `Rafamixer28.github.io`, com `Contents: Read and write`. Configure-o como segredo do Worker administrativo:

   ```powershell
   npx wrangler secret put GITHUB_TOKEN --config cloudflare-admin/wrangler.toml
   ```

10. Após publicar o painel, coloque sua URL (`https://rosany-admin.<sua-conta>.workers.dev/admin`) em `site-config.js` e faça push ao GitHub.

O ícone “R” nas configurações é só um atalho discreto; cada acesso administrativo continua protegido no servidor. Para atualizar o site, faça push na branch `main`; o Cloudflare executará build e deploy com os comandos acima.

## Custos e limites

O plano gratuito tem cotas de Worker, D1 e Cloudflare Access adequadas para um catálogo pequeno, enquanto usadas dentro dos limites publicados. Workers Free permite até 100 mil requisições por dia; D1 Free tem limites diários de leitura e gravação. Consulte [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) e [Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/).

## Acesso pelo APK Android

O Google bloqueia login em WebViews embutidas. Para administrar pelo APK, abra o Worker administrativo no Chrome Custom Tab ou navegador externo. O catálogo público funciona dentro da WebView; o fluxo de login precisa ser aberto pelo navegador do sistema.

As fontes das fotos estão em [`Imagens/creditos.md`](Imagens/creditos.md).
