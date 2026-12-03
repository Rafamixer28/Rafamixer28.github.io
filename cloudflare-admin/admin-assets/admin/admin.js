const $ = (selector) => document.querySelector(selector);
const fields = ["marca", "produto", "apelido", "linha", "fragrancia", "extra", "categoria", "quantidade", "unidades", "validade_min", "validade_max"];
const suggestionLists = {
  marca: "marcaOptions", produto: "produtoOptions", apelido: "apelidoOptions", linha: "linhaOptions",
  fragrancia: "fragranciaOptions", categoria: "categoriaOptions", quantidade: "quantidadeOptions", extra: "extraOptions"
};
const form = $("#productForm");
const toast = $("#toast");
const importModeDialog = $("#importModeDialog");
const destructiveDialog = $("#destructiveDialog");
const publicSite = $("meta[name='public-site-url']").content.replace(/\/$/, "");
let items = [];
let toastTimer;
let selectedId = "";
let pendingImage = null;
let imageObjectUrl = "";
let sortField = "marca";
let sortDirection = 1;

function text(value) { return String(value ?? ""); }
function normalize(value) { return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim(); }
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3600);
}

async function api(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", ...options });
  let payload;
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok) throw new Error(payload.error || `Falha na solicitação (${response.status}).`);
  return payload;
}

function currentUnits(item) {
  const value = Number(String(item.unidades ?? "0").replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function compareField(a, b, field) {
  if (field === "unidades") return (currentUnits(a) - currentUnits(b)) * sortDirection;
  if (field === "validade_min" || field === "validade_max") {
    const dateValue = (value) => {
      const match = text(value).match(/^(\d{1,2})\/(\d{4})$/);
      return match ? Number(match[2]) * 12 + Number(match[1]) : Number.POSITIVE_INFINITY;
    };
    return (dateValue(a[field]) - dateValue(b[field])) * sortDirection;
  }
  return text(a[field]).localeCompare(text(b[field]), "pt-BR", { numeric: true, sensitivity: "base" }) * sortDirection;
}

function updateStats() {
  $("#countProducts").textContent = items.length.toLocaleString("pt-BR");
  $("#countUnits").textContent = items.reduce((sum, item) => sum + currentUnits(item), 0).toLocaleString("pt-BR");
  $("#countMissing").textContent = items.filter((item) => currentUnits(item) === 0).length.toLocaleString("pt-BR");
}

function cell(row, value, className = "", extraHint = "") {
  const td = document.createElement("td");
  td.textContent = text(value) || "—";
  if (className) td.className = className;
  if (extraHint) td.title = extraHint;
  row.append(td);
  return td;
}

function renderStock() {
  updateStats();
  const generalTerms = normalize($("#globalSearch").value).split(/\s+/).filter(Boolean);
  const filters = {
    marca: normalize($("#filterMarca").value),
    produto: normalize($("#filterProduto").value),
    linha: normalize($("#filterLinha").value),
    fragrancia: normalize($("#filterFragrancia").value)
  };
  const mode = $("#stockFilter").value;
  const visible = items.filter((item) => {
    const available = currentUnits(item) > 0;
    const matches = Object.entries(filters).every(([field, query]) => !query || normalize(item[field]).includes(query));
    const searchable = normalize([item.marca, item.produto, item.apelido, item.linha, item.fragrancia,
      item.extra, item.categoria, item.quantidade, item.validade_min, item.validade_max].join(" "));
    const matchesGeneral = generalTerms.every((term) => searchable.includes(term));
    return matches && matchesGeneral && (mode === "all" || (mode === "available" ? available : !available));
  });
  visible.sort((a, b) => compareField(a, b, sortField));
  const tbody = $("#stockRows");
  tbody.replaceChildren();
  if (!visible.length) {
    const row = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 11;
    td.className = "empty-row";
    td.textContent = "Nenhum produto encontrado.";
    row.append(td);
    tbody.append(row);
    return;
  }
  for (const item of visible) {
    const row = document.createElement("tr");
    const extraHint = text(item.extra).trim() ? `Extra: ${text(item.extra).trim()}` : "";
    if (extraHint) {
      row.classList.add("has-extra");
      row.title = extraHint;
    }
    cell(row, item.marca, "", extraHint);
    cell(row, item.produto, "", extraHint);
    cell(row, item.apelido, "", extraHint);
    cell(row, item.linha, "", extraHint);
    cell(row, item.quantidade, "", extraHint);
    cell(row, item.fragrancia, "", extraHint);
    const extraCell = document.createElement("td");
    extraCell.className = "extra-cell";
    if (extraHint) extraCell.title = extraHint;
    const extraValue = document.createElement("span");
    extraValue.className = "extra-value";
    extraValue.textContent = text(item.extra).trim() || "—";
    extraCell.append(extraValue);
    row.append(extraCell);
    if (extraHint) {
      row.tabIndex = 0;
      row.setAttribute("aria-label", `${item.marca}, ${item.produto}, ${item.linha}. ${extraHint}`);
      row.addEventListener("click", (event) => {
        if (matchMedia("(hover: none)").matches && !event.target.closest("button,input,a")) {
          row.classList.toggle("extra-expanded");
        }
      });
    }
    const unitsCell = document.createElement("td");
    const units = document.createElement("input");
    units.className = "unit-input";
    units.type = "number";
    units.min = "0";
    units.step = "any";
    units.inputMode = "decimal";
    units.value = text(item.unidades || 0);
    units.setAttribute("aria-label", `Unidades em estoque de ${item.produto} ${item.linha} ${item.quantidade || ""}`.trim());
    if (extraHint) units.title = extraHint;
    units.addEventListener("change", async () => {
      try {
        const saved = await api(`/api/admin/items/${encodeURIComponent(item.id)}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...item, unidades: units.value })
        });
        replaceItem(saved);
        showToast("Estoque atualizado. O catálogo público já reflete a disponibilidade.");
      } catch (error) { units.value = text(item.unidades || 0); showToast(error.message); }
    });
    unitsCell.append(units);
    row.append(unitsCell);
    cell(row, item.validade_min, "", extraHint);
    cell(row, item.validade_max, "", extraHint);
    const actions = document.createElement("td");
    if (extraHint) actions.title = extraHint;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "row-action";
    edit.textContent = "Editar ficha";
    edit.addEventListener("click", () => { selectTab("products"); selectItem(item.id); });
    actions.append(edit);
    row.append(actions);
    tbody.append(row);
  }
}

function refreshSuggestions() {
  const selectedBrand = normalize($("#marca").value);
  const selectedProduct = normalize($("#produto").value);
  const valuesByField = {
    marca: items.map((item) => item.marca),
    produto: items.filter((item) => !selectedBrand || normalize(item.marca) === selectedBrand).map((item) => item.produto),
    apelido: items.map((item) => item.apelido),
    linha: items.filter((item) => (!selectedBrand || normalize(item.marca) === selectedBrand) &&
      (!selectedProduct || normalize(item.produto) === selectedProduct)).map((item) => item.linha),
    fragrancia: items.filter((item) => (!selectedBrand || normalize(item.marca) === selectedBrand) &&
      (!selectedProduct || normalize(item.produto) === selectedProduct) &&
      (!normalize($("#linha").value) || normalize(item.linha) === normalize($("#linha").value))).map((item) => item.fragrancia),
    categoria: items.map((item) => item.categoria),
    extra: items.filter((item) => (!selectedBrand || normalize(item.marca) === selectedBrand) &&
      (!selectedProduct || normalize(item.produto) === selectedProduct)).map((item) => item.extra),
    quantidade: items.filter((item) => (!selectedBrand || normalize(item.marca) === selectedBrand) &&
      (!selectedProduct || normalize(item.produto) === selectedProduct)).map((item) => item.quantidade)
  };

  for (const [field, listId] of Object.entries(suggestionLists)) {
    const list = $(`#${listId}`);
    const unique = new Map();
    for (const value of valuesByField[field]) {
      const clean = text(value).trim();
      const key = normalize(clean);
      if (key && !unique.has(key)) unique.set(key, clean);
    }
    list.replaceChildren(...[...unique.values()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((value) => {
      const option = document.createElement("option");
      option.value = value;
      return option;
    }));
  }
}

function publicImagePath(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${publicSite}/${path.replace(/^\.\//, "").replace(/^\//, "")}`;
}

function renderPicker() {
  const query = normalize($("#productSearch").value);
  const list = $("#productPickerList");
  list.replaceChildren();
  const filtered = items.filter((item) => normalize([item.marca, item.produto, item.apelido, item.linha, item.fragrancia, item.quantidade, item.extra].join(" ")).includes(query));
  for (const item of filtered) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `picker-item${item.id === selectedId ? " selected" : ""}`;
    const title = document.createElement("strong");
    title.textContent = `${item.produto}${item.apelido ? ` (${item.apelido})` : ""} · ${item.linha}${item.quantidade ? ` · ${item.quantidade}` : ""}`;
    const subtitle = document.createElement("span");
    subtitle.textContent = `${item.marca}${item.fragrancia ? ` · ${item.fragrancia}` : ""}${item.extra ? ` · ${item.extra}` : ""}`;
    button.append(title, subtitle);
    button.addEventListener("click", () => selectItem(item.id));
    list.append(button);
  }
}

function setPreview(path) {
  if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
  imageObjectUrl = "";
  const image = $("#imagePreview");
  const placeholder = $("#imagePlaceholder");
  if (!path) {
    image.removeAttribute("src");
    image.hidden = true;
    placeholder.hidden = false;
    return;
  }
  image.src = publicImagePath(path);
  image.hidden = false;
  placeholder.hidden = true;
}

function selectItem(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item) return;
  selectedId = item.id;
  pendingImage = null;
  $("#imageFile").value = "";
  $("#formTitle").textContent = "Editar produto";
  $("#deleteProduct").hidden = false;
  $("#formMessage").textContent = "";
  for (const field of fields) $(`#${field === "validade_min" ? "validadeMin" : field === "validade_max" ? "validadeMax" : field}`).value = text(item[field]);
  $("#itemId").value = item.id;
  refreshSuggestions();
  setPreview(item.imagem_path);
  renderPicker();
}

function newItem() {
  selectedId = "";
  pendingImage = null;
  form.reset();
  $("#itemId").value = "";
  $("#unidades").value = "0";
  $("#formTitle").textContent = "Novo produto";
  $("#deleteProduct").hidden = true;
  $("#formMessage").textContent = "";
  $("#imageFile").value = "";
  setPreview("");
  refreshSuggestions();
  renderPicker();
}

function formRecord() {
  return {
    marca: $("#marca").value.trim(),
    produto: $("#produto").value.trim(),
    apelido: $("#apelido").value.trim(),
    linha: $("#linha").value.trim(),
    fragrancia: $("#fragrancia").value.trim(),
    extra: $("#extra").value.trim(),
    categoria: $("#categoria").value.trim(),
    quantidade: $("#quantidade").value.trim(),
    unidades: $("#unidades").value,
    validade_min: $("#validadeMin").value.trim(),
    validade_max: $("#validadeMax").value.trim()
  };
}

function replaceItem(saved) {
  const index = items.findIndex((item) => item.id === saved.id);
  if (index >= 0) items[index] = saved;
  else items.unshift(saved);
  renderStock();
  renderPicker();
  refreshSuggestions();
}

async function submitProduct(event) {
  event.preventDefault();
  const id = $("#itemId").value;
  const method = id ? "PUT" : "POST";
  const path = id ? `/api/admin/items/${encodeURIComponent(id)}` : "/api/admin/items";
  const saveButton = form.querySelector("[type='submit']");
  saveButton.disabled = true;
  try {
    let saved = await api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(formRecord()) });
    if (pendingImage) {
      const payload = new FormData();
      payload.set("id", saved.id);
      payload.set("image", pendingImage);
      const uploaded = await api("/api/admin/image", { method: "POST", body: payload });
      saved = { ...saved, imagem_path: uploaded.imagem_path };
      $("#formMessage").textContent = "Imagem registrada; o catálogo atualiza quando a publicação terminar.";
    }
    replaceItem(saved);
    selectedId = saved.id;
    $("#itemId").value = saved.id;
    $("#formTitle").textContent = "Editar produto";
    $("#deleteProduct").hidden = false;
    setPreview(saved.imagem_path);
    pendingImage = null;
    showToast("Produto salvo com sucesso.");
  } catch (error) { showToast(error.message); }
  finally { saveButton.disabled = false; }
}

async function deleteSelected() {
  if (!selectedId) return;
  const item = items.find((entry) => entry.id === selectedId);
  if (!confirm(`Excluir “${item?.produto || "este produto"}” do estoque?`)) return;
  try {
    await api(`/api/admin/items/${encodeURIComponent(selectedId)}`, { method: "DELETE" });
    items = items.filter((entry) => entry.id !== selectedId);
    newItem();
    renderStock();
    showToast("Produto excluído.");
  } catch (error) { showToast(error.message); }
}

function chooseImportMode(productCount, unitCount) {
  $("#importModeSummary").textContent = `A planilha contém ${productCount.toLocaleString("pt-BR")} produtos e ${unitCount.toLocaleString("pt-BR")} unidades. Escolha como aplicar esses dados.`;
  const result = new Promise((resolve) => {
    importModeDialog.addEventListener("close", () => resolve(importModeDialog.returnValue), { once: true });
  });
  importModeDialog.returnValue = "";
  importModeDialog.showModal();
  return result;
}

async function confirmDestructiveAction(action) {
  const isOverwrite = action === "overwrite";
  const questions = [
    "Isso irá limpar todo o estoque atual, tem certeza?",
    "Não tem como reverter essa ação, continuar?",
    "Última chance!"
  ];
  const cancelLabels = ["Cancelar", "Cancelar", isOverwrite ? "Na verdade eu prefiro tudo com está" : "Na verdade eu prefiro manter meus dados"];
  const confirmLabels = ["Confirmar", "Confirmar", isOverwrite ? "Tenho certeza e quero sobrescrever tudo" : "Tenho certeza e quero apagar tudo"];

  for (let step = 0; step < questions.length; step += 1) {
    destructiveDialog.className = `destructive-dialog destructive-dialog--${isOverwrite ? "overwrite" : "clear"}`;
    $("#destructiveStep").textContent = `Etapa ${step + 1} de 3`;
    $("#destructiveTitle").textContent = isOverwrite ? "Sobrescrever estoque" : "Limpar todo o estoque";
    $("#destructiveQuestion").textContent = questions[step];
    $("#destructiveDescription").textContent = isOverwrite
      ? "A planilha substituirá os produtos atuais. Os produtos que não estiverem no arquivo serão removidos."
      : "Todos os produtos e registros de estoque deste painel serão apagados.";
    $("#destructiveConfirm").textContent = confirmLabels[step];
    $("#destructiveCancel").textContent = cancelLabels[step];
    const result = new Promise((resolve) => {
      destructiveDialog.addEventListener("close", () => resolve(destructiveDialog.returnValue), { once: true });
    });
    destructiveDialog.returnValue = "";
    destructiveDialog.showModal();
    if (await result !== "confirm") return false;
  }
  return true;
}

async function clearAllStock() {
  if (!await confirmDestructiveAction("clear")) return;
  const button = $("#clearAllButton");
  button.disabled = true;
  try {
    const result = await api("/api/admin/items", { method: "DELETE" });
    items = [];
    selectedId = "";
    newItem();
    renderStock();
    showToast(`${Number(result.deleted || 0).toLocaleString("pt-BR")} produtos removidos do estoque.`);
  } catch (error) { showToast(error.message); }
  finally { button.disabled = false; }
}

function selectTab(name) {
  for (const button of document.querySelectorAll(".admin-tab")) {
    const active = button.dataset.tab === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  }
  $("#stockPanel").hidden = name !== "stock";
  $("#productsPanel").hidden = name !== "products";
  if (name === "products") renderPicker();
}

function headerKey(value) {
  return normalize(value).replace(/[^a-z0-9]/g, "");
}

function valueAt(row, index) {
  return index < 0 ? undefined : text(row[index]).trim();
}

async function importWorkbook(file) {
  if (typeof XLSX === "undefined") throw new Error("Biblioteca de planilhas indisponível; recarregue a página com conexão à internet.");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: false, raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false, blankrows: false });
  if (!rows.length) throw new Error("A planilha não contém linhas.");
  const headers = rows[0].map(headerKey);
  const indexes = {
    marca: headers.indexOf("marca"), produto: headers.indexOf("produto"), apelido: headers.indexOf("apelido"), linha: headers.indexOf("linha"),
    fragrancia: headers.indexOf("fragrancia"), extra: headers.indexOf("extra"), quantidade: headers.indexOf("quantidade"),
    unidades: headers.indexOf("unidades"), validade_min: headers.indexOf("validademin"), validade_max: headers.indexOf("validademax"),
    categoria: headers.indexOf("categoria")
  };
  const identityFields = ["marca", "produto", "linha", "fragrancia", "extra", "quantidade", "unidades"];
  const missing = identityFields.filter((key) => indexes[key] < 0);
  if (missing.length) {
    const labels = { marca: "Marca", produto: "Produto", linha: "Linha", fragrancia: "Fragrância", extra: "Extra", quantidade: "Quantidade", unidades: "Unidades" };
    throw new Error(`A planilha precisa incluir as colunas: ${missing.map((key) => labels[key]).join(", ")}.`);
  }
  const records = rows.slice(1).map((row) => {
    const record = {};
    for (const key of Object.keys(indexes)) if (indexes[key] >= 0) record[key] = valueAt(row, indexes[key]);
    return record;
  }).filter((record) => record.marca || record.produto || record.linha);
  if (!records.length) throw new Error("Nenhum produto encontrado na planilha.");
  const totalUnits = records.reduce((sum, record) => sum + (Number(String(record.unidades || "0").replace(",", ".")) || 0), 0);
  const stockedRows = records.filter((record) => (Number(String(record.unidades || "0").replace(",", ".")) || 0) > 0).length;
  const datedRows = records.filter((record) => record.validade_min || record.validade_max).length;
  const mode = await chooseImportMode(records.length, totalUnits);
  if (!["add", "overwrite"].includes(mode)) return;
  if (mode === "overwrite" && !await confirmDestructiveAction("overwrite")) return;
  const result = await api("/api/admin/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, records }) });
  const loaded = await loadItems();
  const visibleUnits = items.reduce((sum, item) => sum + currentUnits(item), 0);
  const databaseUnits = Number(result.databaseUnits);
  const importedUnits = Number(result.importedUnits);
  const databaseProducts = Number(result.databaseProducts);
  const snapshotMismatch = mode === "overwrite" && (databaseUnits !== importedUnits || Number(result.products) !== databaseProducts);
  const invalidAddCount = mode === "add" && databaseProducts < Number(result.products);
  if (!loaded || !Number.isFinite(databaseUnits) || !Number.isFinite(importedUnits) ||
      importedUnits !== totalUnits || snapshotMismatch || invalidAddCount ||
      items.length !== databaseProducts || visibleUnits !== databaseUnits) {
    showToast(`Importação não conferiu: planilha ${records.length} produtos e ${totalUnits.toLocaleString("pt-BR")} unidades; banco ${databaseProducts} produtos e ${databaseUnits.toLocaleString("pt-BR")} unidades.`);
    return;
  }
  showToast(mode === "overwrite"
    ? `${result.products} produtos substituídos. ${Number(result.importedUnits).toLocaleString("pt-BR")} unidades. ${Number(result.deleted || 0)} itens antigos removidos.`
    : `${result.products} produtos adicionados ou atualizados. Estoque atual: ${databaseProducts} produtos e ${databaseUnits.toLocaleString("pt-BR")} unidades.`);
}

async function optimizeImage(file) {
  const supported = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (file.size > 8 * 1024 * 1024) throw new Error("A imagem original precisa ter até 8 MB.");
  if (supported && file.size <= 1800 * 1024) return file;
  if (typeof createImageBitmap !== "function") {
    if (supported && file.size <= 4 * 1024 * 1024) return file;
    throw new Error("Este formato não pode ser convertido neste navegador. Escolha JPG, PNG ou WebP.");
  }
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("Não foi possível abrir essa foto. Escolha JPG, PNG ou WebP."); }
  const scale = Math.min(1, 1800 / bitmap.width, 2200 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", .84));
  if (!blob) {
    if (supported && file.size <= 4 * 1024 * 1024) return file;
    throw new Error("O navegador não conseguiu otimizar essa foto. Escolha JPG, PNG ou WebP.");
  }
  if (blob.size > 4 * 1024 * 1024) throw new Error("A imagem continua grande após otimização; escolha uma foto menor.");
  const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
  return new File([blob], name, { type: "image/webp", lastModified: Date.now() });
}

function exportWorkbook() {
  if (typeof XLSX === "undefined") { showToast("Biblioteca de planilhas indisponível."); return; }
  const headers = ["Marca", "Produto", "Apelido", "Linha", "Fragrância", "Extra", "Categoria", "Quantidade", "Unidades", "Validade Min", "Validade Max"];
  const rows = [headers, ...items.map((item) => [item.marca, item.produto, item.apelido || "", item.linha, item.fragrancia, item.extra, item.categoria, item.quantidade, item.unidades, item.validade_min, item.validade_max])];
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet["!cols"] = headers.map(() => ({ wch: 22 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Estoque");
  XLSX.writeFile(workbook, `rosany-estoque-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function loadItems() {
  try {
    items = await api("/api/admin/items");
    renderStock();
    renderPicker();
    if (selectedId && items.some((item) => item.id === selectedId)) selectItem(selectedId);
    else newItem();
    return true;
  } catch (error) {
    showToast(error.message);
    $("#stockRows").replaceChildren();
    return false;
  }
}

for (const button of document.querySelectorAll(".admin-tab")) button.addEventListener("click", () => selectTab(button.dataset.tab));
$("#newProductButton").addEventListener("click", () => { selectTab("products"); newItem(); });
$("#newProductButtonAlt").addEventListener("click", newItem);
$("#globalSearch").addEventListener("input", renderStock);
for (const id of ["filterMarca", "filterProduto", "filterLinha", "filterFragrancia"]) $(`#${id}`).addEventListener("input", renderStock);
for (const id of ["marca", "produto", "linha"]) $(`#${id}`).addEventListener("input", refreshSuggestions);
$("#stockFilter").addEventListener("change", renderStock);
$("#productSearch").addEventListener("input", renderPicker);
for (const heading of document.querySelectorAll("th[data-sort]")) {
  heading.tabIndex = 0;
  heading.setAttribute("role", "button");
  const activate = () => {
    const nextField = heading.dataset.sort;
    sortDirection = sortField === nextField ? sortDirection * -1 : 1;
    sortField = nextField;
    for (const cell of document.querySelectorAll("th[data-sort]")) {
      cell.setAttribute("aria-sort", cell === heading ? (sortDirection === 1 ? "ascending" : "descending") : "none");
    }
    renderStock();
  };
  heading.addEventListener("click", activate);
  heading.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } });
}
form.addEventListener("submit", submitProduct);
$("#deleteProduct").addEventListener("click", deleteSelected);
$("#importButton").addEventListener("click", () => $("#importFile").click());
$("#clearAllButton").addEventListener("click", clearAllStock);
$("#importFile").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try { await importWorkbook(file); }
  catch (error) { showToast(error.message); }
  event.target.value = "";
});
$("#exportButton").addEventListener("click", exportWorkbook);
$("#imageFile").addEventListener("change", async (event) => {
  const chosen = event.target.files?.[0];
  if (!chosen) return;
  pendingImage = null;
  $("#formMessage").textContent = "Preparando imagem…";
  try { pendingImage = await optimizeImage(chosen); }
  catch (error) { $("#formMessage").textContent = ""; event.target.value = ""; showToast(error.message); return; }
  if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
  imageObjectUrl = URL.createObjectURL(pendingImage);
  $("#imagePreview").src = imageObjectUrl;
  $("#imagePreview").hidden = false;
  $("#imagePlaceholder").hidden = true;
  $("#formMessage").textContent = pendingImage.size < chosen.size ? "Imagem otimizada para envio." : "Imagem pronta para envio.";
});

loadItems();
