const themeToggle = document.querySelector("#themeToggle");
const root = document.documentElement;
const savedTheme = window.localStorage.getItem("rosany-theme");
const themeColor = document.querySelector('meta[name="theme-color"]');

if (savedTheme === "dark") root.dataset.theme = "dark";

function updateThemeButton() {
  const dark = root.dataset.theme === "dark";
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Ativar modo claro" : "Ativar modo escuro");
  themeColor.content = dark ? "#1d171b" : "#fff7fa";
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

const pixQrTrigger = document.querySelector("#pixQrTrigger");
const pixDialog = document.querySelector("#pixDialog");
const pixDialogClose = document.querySelector("#pixDialogClose");

function openPixDialog() {
  if (!pixDialog.open) {
    pixDialog.showModal();
    pixDialogClose.focus({ preventScroll: true });
  }
}

pixQrTrigger.addEventListener("click", openPixDialog);
pixQrTrigger.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  openPixDialog();
});
pixDialogClose.addEventListener("click", () => pixDialog.close());
pixDialog.addEventListener("click", (event) => {
  if (event.target === pixDialog) pixDialog.close();
});

const catalogTree = document.querySelector("#productGrid");
const catalogTools = document.querySelector("#catalogTools");
const searchInput = document.querySelector("#searchInput");
const categoryFilter = document.querySelector("#categoryFilter");
const lineImageOverrides = {
  "natura|tododia": "./Imagens/creme-corporal.jpg",
  "natura|kriska": "./Imagens/kriska.jpg",
  "natura|faces": "./Imagens/faces.jpg",
  "natura|seve": "./Imagens/seve.jpg",
  "natura|kaiak": "./Imagens/colonia-kaiak.jpg",
  "natura|lumina": "./Imagens/cabelos.jpg",
  "avon|color trend": "./Imagens/color-trend.jpg",
  "avon|power stay": "./Imagens/maquiagem.jpg",
  "cool gear|garrafa de hidratacao": "./Imagens/garrafas.jpg"
};
const brandOrder = ["natura", "avon", "cool gear"];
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

function lineSlug(value) {
  return normalize(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function showMessage(title, body) {
  catalogTree.replaceChildren();
  const card = makeElement("div", "catalog-message");
  card.append(makeElement("h3", "", title));
  card.append(makeElement("p", "", body));
  catalogTree.append(card);
  catalogTree.setAttribute("aria-busy", "false");
}

function lineImage(brand, line) {
  const override = lineImageOverrides[`${normalize(brand)}|${normalize(line)}`];
  return override || `./Imagens/linhas/${lineSlug(brand)}-${lineSlug(line)}.svg`;
}

function appendVariantList(group, items) {
  const list = makeElement("ul", "variant-list");
  const sorted = [...items].sort((a, b) => (a.variacao || "").localeCompare(b.variacao || "", "pt-BR") || (a.detalhe || "").localeCompare(b.detalhe || "", "pt-BR"));

  sorted.forEach((item) => {
    const row = makeElement("li", "variant-row");
    row.append(makeElement("span", "variant-name", item.variacao || item.produto));
    if (item.detalhe) row.append(makeElement("span", "variant-detail", item.detalhe));
    list.append(row);
  });

  group.append(list);
}

function makeLineCard(brand, lineName, types, autoOpen) {
  const card = document.createElement("details");
  card.className = "line-card";
  card.open = autoOpen;

  const summary = document.createElement("summary");
  const image = document.createElement("img");
  image.className = "line-image";
  image.src = lineImage(brand, lineName);
  image.alt = `Imagem ilustrativa da linha ${lineName}`;
  image.loading = "lazy";
  image.addEventListener("error", () => {
    image.hidden = true;
    image.onerror = null;
  });

  const heading = makeElement("span", "line-heading");
  heading.append(makeElement("span", "line-label", "Linha"));
  heading.append(makeElement("h4", "line-name", lineName));
  heading.append(makeElement("span", "line-open-label", "Ver produtos e variações"));
  summary.append(image, heading, makeElement("span", "line-chevron", "⌄"));
  card.append(summary);

  const content = makeElement("div", "line-content");
  const sortedTypes = [...types.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  sortedTypes.forEach((type) => {
    const typeGroup = makeElement("section", "type-group");
    typeGroup.append(makeElement("h5", "type-name", type.name));
    appendVariantList(typeGroup, type.items);
    content.append(typeGroup);
  });
  card.append(content);
  return card;
}

function groupProducts(items) {
  const brands = new Map();
  items.forEach((item) => {
    const brandKey = normalize(item.marca);
    if (!brands.has(brandKey)) brands.set(brandKey, { name: item.marca, lines: new Map() });
    const brand = brands.get(brandKey);
    const lineKey = normalize(item.linha);
    if (!brand.lines.has(lineKey)) brand.lines.set(lineKey, { name: item.linha, types: new Map() });
    const line = brand.lines.get(lineKey);
    const typeKey = normalize(item.produto);
    if (!line.types.has(typeKey)) line.types.set(typeKey, { name: item.produto, items: [] });
    line.types.get(typeKey).items.push(item);
  });
  return [...brands.values()];
}

function renderCatalog() {
  const query = normalize(searchInput.value);
  const selectedCategory = normalize(categoryFilter.value);
  const filtered = products.filter((product) => {
    const searchableText = normalize([product.marca, product.linha, product.produto, product.variacao, product.detalhe, product.categoria].join(" "));
    const matchesQuery = !query || searchableText.includes(query);
    const matchesCategory = !selectedCategory || normalize(product.categoria) === selectedCategory;
    return matchesQuery && matchesCategory;
  });

  catalogTree.replaceChildren();
  if (!filtered.length) {
    showMessage("Nenhum produto encontrado", "Tente outro termo ou escolha outra categoria.");
    return;
  }

  const sortedBrands = groupProducts(filtered).sort((a, b) => {
    const indexA = brandOrder.indexOf(normalize(a.name));
    const indexB = brandOrder.indexOf(normalize(b.name));
    return (indexA < 0 ? 99 : indexA) - (indexB < 0 ? 99 : indexB) || a.name.localeCompare(b.name, "pt-BR");
  });

  sortedBrands.forEach((brand) => {
    const brandSection = makeElement("section", "brand-section");
    brandSection.append(makeElement("h3", "brand-title", brand.name));
    const lineGrid = makeElement("div", "line-grid");
    [...brand.lines.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")).forEach((line) => {
      lineGrid.append(makeLineCard(brand.name, line.name, line.types, Boolean(query || selectedCategory)));
    });
    brandSection.append(lineGrid);
    catalogTree.append(brandSection);
  });
  catalogTree.setAttribute("aria-busy", "false");
}

async function loadCatalog() {
  try {
    const response = await fetch("./catalogo.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar o catálogo.");
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("O formato do catálogo está incorreto.");
    products = data.filter((item) => item && typeof item === "object" && item.produto && item.marca && item.linha);

    const categories = [...new Set(products.map((item) => item.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    categories.forEach((category) => categoryFilter.add(new Option(category, category)));
    catalogTools.hidden = false;
    searchInput.addEventListener("input", renderCatalog);
    categoryFilter.addEventListener("change", renderCatalog);
    renderCatalog();
  } catch (error) {
    showMessage("Não foi possível abrir o catálogo", "Atualize a página ou tente novamente mais tarde.");
    console.error(error);
  }
}

loadCatalog();
