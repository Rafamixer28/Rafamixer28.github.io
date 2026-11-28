const themeToggle = document.querySelector("#themeToggle");
const root = document.documentElement;
const savedTheme = window.localStorage.getItem("rosany-theme");

if (savedTheme === "dark") root.dataset.theme = "dark";

function updateThemeButton() {
  const dark = root.dataset.theme === "dark";
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Ativar modo claro" : "Ativar modo escuro");
}

themeToggle.addEventListener("click", () => {
  const dark = root.dataset.theme !== "dark";
  if (dark) root.dataset.theme = "dark";
  else delete root.dataset.theme;
  window.localStorage.setItem("rosany-theme", dark ? "dark" : "light");
  updateThemeButton();
});
updateThemeButton();

const whatsappNumber = document.body.dataset.whatsappNumber.replace(/\D/g, "");
const whatsappUrl = (message) => `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;

document.querySelectorAll(".whatsapp-link").forEach((link) => {
  link.href = whatsappUrl(link.dataset.message || "Olá! Vim pelo site Rosany Boutique.");
});

const productGrid = document.querySelector("#productGrid");
const catalogTools = document.querySelector("#catalogTools");
const searchInput = document.querySelector("#searchInput");
const categoryFilter = document.querySelector("#categoryFilter");
const fallbackImages = {
  "perfumaria": "./Imagens/perfumaria.jpg",
  "cuidados pessoais": "./Imagens/creme-corporal.jpg",
  "maquiagem": "./Imagens/maquiagem.jpg",
  "cabelos": "./Imagens/cabelos.jpg",
  "casa e cozinha": "./Imagens/casa.jpg",
  "garrafas e acessorios": "./Imagens/garrafas.jpg"
};
let products = [];

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function categoryImage(category) {
  return fallbackImages[normalize(category)] || "./Imagens/perfumaria.jpg";
}

function showMessage(title, body, showContact = false) {
  productGrid.replaceChildren();
  const card = makeElement("div", "catalog-message");
  card.append(makeElement("h3", "", title));
  card.append(makeElement("p", "", body));
  if (showContact) {
    const contact = makeElement("a", "button button-primary", "Consultar pelo WhatsApp");
    contact.href = whatsappUrl("Olá! Gostaria de conhecer os produtos da Rosany Boutique.");
    card.append(contact);
  }
  productGrid.append(card);
  productGrid.setAttribute("aria-busy", "false");
}

function makeProductCard(product) {
  const card = makeElement("article", "product-card");
  const imageWrap = makeElement("div", "product-image");
  const image = document.createElement("img");
  image.src = product.imagem || categoryImage(product.categoria);
  image.alt = product.imagemAlt || `Imagem ilustrativa de ${product.categoria || "produto"}`;
  image.loading = "lazy";
  image.addEventListener("error", () => {
    image.src = categoryImage(product.categoria);
    image.onerror = null;
  });
  imageWrap.append(image);

  const body = makeElement("div", "product-body");
  if (product.categoria) body.append(makeElement("span", "product-category", product.categoria));
  const title = [product.produto, product.variacao].filter(Boolean).join(" — ");
  body.append(makeElement("h3", "product-title", title || "Produto"));

  const brand = makeElement("p", "product-meta");
  brand.append(makeElement("span", "", "Marca"), makeElement("strong", "", product.marca || "Consulte"));
  body.append(brand);
  const line = makeElement("p", "product-meta");
  line.append(makeElement("span", "", "Linha"), makeElement("strong", "", product.linha || "Consulte"));
  body.append(line);

  if (product.detalhe) body.append(makeElement("p", "product-detail", product.detalhe));

  const inquiry = makeElement("a", "button button-primary", "Consultar este produto");
  inquiry.href = whatsappUrl(`Olá! Tenho interesse em ${product.produto || "um produto"}${product.variacao ? ` (${product.variacao})` : ""}, da marca ${product.marca || ""}, linha ${product.linha || ""}.`);
  inquiry.target = "_blank";
  inquiry.rel = "noopener noreferrer";
  body.append(inquiry);
  card.append(imageWrap, body);
  return card;
}

function renderProducts() {
  const query = normalize(searchInput.value);
  const selectedCategory = normalize(categoryFilter.value);
  const filtered = products.filter((product) => {
    const text = normalize([product.produto, product.marca, product.linha, product.variacao, product.detalhe, product.categoria].join(" "));
    return (!query || text.includes(query)) && (!selectedCategory || normalize(product.categoria) === selectedCategory);
  });

  productGrid.replaceChildren();
  if (!filtered.length) {
    showMessage("Nenhum produto encontrado", "Tente outro termo ou selecione outra categoria.");
    return;
  }

  filtered.forEach((product) => productGrid.append(makeProductCard(product)));
  productGrid.setAttribute("aria-busy", "false");
}

async function loadCatalog() {
  try {
    const response = await fetch("./catalogo.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar o catálogo.");
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("O formato do catálogo está incorreto.");
    products = data.filter((item) => item && typeof item === "object" && item.produto);

    const categories = [...new Set(products.map((item) => item.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    categories.forEach((category) => categoryFilter.add(new Option(category, category)));
    catalogTools.hidden = false;
    searchInput.addEventListener("input", renderProducts);
    categoryFilter.addEventListener("change", renderProducts);
    renderProducts();
  } catch (error) {
    showMessage("Não foi possível abrir o catálogo", "Atualize a página ou tente novamente mais tarde.");
    console.error(error);
  }
}

loadCatalog();
