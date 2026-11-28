# Rosany Boutique

Catálogo estático em português, pronto para o GitHub Pages. A cliente consulta os produtos e combina a compra manualmente pelo WhatsApp. A página não publica preço nem quantidade em estoque.

## Conteúdo

- `index.html`, `styles.css` e `app.js`: página da loja, visual rosa com alternância para modo escuro, busca/filtros e navegação compatível com toque.
- `catalogo.json`: 364 produtos únicos extraídos da planilha, sem preço nem quantidade de estoque.
- `logo.png`: identidade visual no cabeçalho e no ícone da página.
- `capa.png`: imagem de fundo da área de destaque, abaixo do cabeçalho; recebe uma camada clara ou escura conforme o tema.
- `pix.png`: QR Code no cabeçalho. Toque/clique ou clique com o botão direito para ampliá-lo; o link “Meu Pix” abre `https://linkspix.app/rosany`.
- `Imagens/`: fotos e ilustrações verticais para as linhas. Cada linha tem uma imagem exclusiva; tipos de produto e variantes são exibidos somente como texto.
- `scripts/gerar_ilustracoes_linha.py`: recria as ilustrações SVG exclusivas das linhas sem foto específica.

No catálogo, a hierarquia é **Marca → Linha → Tipo de produto → Variação**. Natura, Avon e Cool Gear têm seções próprias. As linhas podem ser abertas para consultar os produtos e variantes; a busca e o filtro por categoria encontram itens em todos os níveis. Cada uma das 92 combinações de marca/linha tem um arquivo de imagem próprio; as linhas sem foto específica usam ilustrações de produtos diferentes, sem pessoas ou animais.

## WhatsApp

O botão de contato está configurado para `84 9 9905-0467`. Para trocar o número, edite `data-whatsapp-number` na tag `<body>` de `index.html`, usando apenas números e incluindo o código do país `55` (por exemplo, `5584999050467`).

## Publicar no GitHub Pages

O repositório deste projeto é `Rafamixer28.github.io`. Para transferir e publicar os arquivos:

1. Coloque os arquivos do site (`index.html`, `styles.css`, `app.js`, `catalogo.json`, `logo.png`, `capa.png`, `pix.png`, `scripts` e `Imagens`) na pasta principal do repositório. Preserve a estrutura de pastas.
2. Abra o terminal dentro da pasta do projeto e execute:

   ```powershell
   git add index.html styles.css app.js catalogo.json logo.png capa.png pix.png scripts Imagens README.md
   git commit -m "Atualiza catálogo Rosany Boutique"
   git push origin main
   ```

3. No GitHub, abra o repositório **Rafamixer28/Rafamixer28.github.io** e vá a **Settings → Pages**.
4. Em **Build and deployment**, selecione **Deploy from a branch**.
5. Escolha a branch `main` e a pasta `/(root)`, depois clique em **Save**.
6. Aguarde o GitHub publicar o site em [https://rafamixer28.github.io/](https://rafamixer28.github.io/). A primeira publicação pode levar alguns minutos.

Depois, para atualizar o catálogo, edite os arquivos, repita os três comandos do passo 2 e aguarde a publicação automática.

## Atualizar os produtos

O site lê `catalogo.json`. Mantenha os campos `marca`, `produto`, `linha`, `variacao`, `detalhe`, `categoria`, `imagem` e `imagemAlt`; não adicione dados internos de estoque ou valores. Os caminhos de imagem são relativos à raiz, por exemplo `./Imagens/perfumaria.jpg`.

As imagens e suas fontes estão relacionadas em [`Imagens/creditos.md`](Imagens/creditos.md).

## Pré-visualizar no computador

Como o catálogo é carregado de um arquivo JSON, visualize o site por um servidor local, em vez de abrir `index.html` diretamente. No Visual Studio Code, instale a extensão Live Server, abra a pasta do projeto, clique com o botão direito em `index.html` e escolha **Open with Live Server**.
