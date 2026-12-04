const $ = (selector) => document.querySelector(selector);
const itemFields = ["marca", "produto", "apelido", "linha", "fragrancia", "extra", "categoria", "quantidade", "unidades", "validade_min", "validade_max"];
const optionKinds = ["marca", "produto", "linha", "fragrancia", "quantidade", "extra"];
const optionLabels = {
  marca: "Marca", produto: "Produto", linha: "Linha", fragrancia: "Fragrância",
  quantidade: "Quantidade / Tamanho", extra: "Extra"
};
const selectionButtons = {
  marca: "selectMarca", produto: "selectProduto", linha: "selectLinha", fragrancia: "selectFragrancia",
  quantidade: "selectQuantidade", extra: "selectExtra"
};
const form = $("#productForm");
const toast = $("#toast");
const importModeDialog = $("#importModeDialog");
const destructiveDialog = $("#destructiveDialog");
const optionDialog = $("#optionDialog");
const publicSite = $("meta[name='public-site-url']").content.replace(/\/$/, "");
let items = [];
let options = Object.fromEntries(optionKinds.map((kind) => [kind, []]));
let stockFilters = { marca: "", produto: "", linha: "", fragrancia: "" };
let toastTimer;
let selectedId = "";
let pendingOptionImage = null;
let optionImageObjectUrl = "";
let sortField = "marca";
let sortDirection = 1;
let optionContext = null;
let editingOption = null;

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
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function monthFromStorage(value) {
  const match = text(value).match(/^(\d{1,2})\/(\d{4})$/);
  return match ? `${match[2]}-${String(match[1]).padStart(2, "0")}` : "";
}

function monthToStorage(value) {
  const match = text(value).match(/^(\d{4})-(\d{2})$/);
  return match ? `${match[2]}/${match[1]}` : text(value).trim();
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

function cell(row, value, className = "") {
  const td = document.createElement("td");
  td.textContent = text(value) || "—";
  if (className) td.className = className;
  row.append(td);
  return td;
}

function optionFor(kind, value, item = {}) {
  const key = normalize(value);
  if (!key) return null;
  const scope = kind === "produto" ? normalize(item.marca) : "";
  return (options[kind] || []).find((option) => normalize(option.value) === key &&
    (kind !== "produto" || !scope || normalize(option.scope_label) === scope || normalize(option.scope_key) === scope)) || null;
}

function aliasesForItem(item) {
  return optionKinds.map((kind) => optionFor(kind, item[kind], item)?.alias || "");
}

function renderStockFilters() {
  for (const kind of Object.keys(stockFilters)) {
    const button = $(`#filter${kind[0].toUpperCase()}${kind.slice(1)}`);
    const value = stockFilters[kind];
    button.textContent = value || (kind === "produto" ? "Todos" : "Todas");
    button.setAttribute("aria-label", `${optionLabels[kind]}: ${button.textContent}. Clique para escolher.`);
  }
}

function renderStock() {
  updateStats();
  renderStockFilters();
  const generalTerms = normalize($("#globalSearch").value).split(/\s+/).filter(Boolean);
  const mode = $("#stockFilter").value;
  const visible = items.filter((item) => {
    const available = currentUnits(item) > 0;
    const matchesOptions = Object.entries(stockFilters).every(([field, query]) => !query || normalize(item[field]) === normalize(query));
    const searchable = normalize([
      item.marca, item.produto, item.apelido, item.linha, item.fragrancia, item.extra,
      item.categoria, item.quantidade, item.validade_min, item.validade_max, ...aliasesForItem(item)
    ].join(" "));
    const matchesGeneral = generalTerms.every((term) => searchable.includes(term));
    return matchesOptions && matchesGeneral && (mode === "all" || (mode === "available" ? available : !available));
  });
  visible.sort((a, b) => compareField(a, b, sortField));
  const tbody = $("#stockRows");
  tbody.replaceChildren();
  if (!visible.length) {
    const row = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 10;
    td.className = "empty-row";
    td.textContent = "Nenhum produto encontrado.";
    row.append(td);
    tbody.append(row);
    return;
  }
  for (const item of visible) {
    const row = document.createElement("tr");
    cell(row, item.marca);
    cell(row, item.produto);
    cell(row, item.linha);
    cell(row, item.quantidade);
    cell(row, item.fragrancia);
    const extraCell = document.createElement("td");
    extraCell.className = "extra-cell";
    const extraValue = document.createElement("span");
    extraValue.className = "extra-value";
    extraValue.textContent = text(item.extra).trim() || "—";
    extraCell.append(extraValue);
    row.append(extraCell);
    const unitsCell = document.createElement("td");
    const units = document.createElement("input");
    units.className = "unit-input";
    units.type = "number";
    units.min = "0";
    units.step = "1";
    units.inputMode = "numeric";
    units.value = text(item.unidades || 0);
    units.setAttribute("aria-label", `Unidades em estoque de ${item.produto} ${item.linha} ${item.quantidade || ""}`.trim());
    units.addEventListener("change", async () => {
      if (!Number.isInteger(Number(units.value)) || Number(units.value) < 0) {
        units.value = text(item.unidades || 0);
        showToast("Unidades deve ser um número inteiro igual ou maior que zero.");
        return;
      }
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
    cell(row, item.validade_min);
    cell(row, item.validade_max);
    const actions = document.createElement("td");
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

function publicImagePath(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${publicSite}/${path.replace(/^\.\//, "").replace(/^\//, "")}`;
}

function renderPicker() {
  const query = normalize($("#productSearch").value);
  const list = $("#productPickerList");
  list.replaceChildren();
  const filtered = items.filter((item) => normalize([
    item.marca, item.produto, item.apelido, item.linha, item.fragrancia, item.quantidade,
    item.extra, item.categoria, ...aliasesForItem(item)
  ].join(" ")).includes(query));
  for (const item of filtered) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `picker-item${item.id === selectedId ? " selected" : ""}`;
    const title = document.createElement("strong");
    title.textContent = `${item.produto} · ${item.linha}${item.quantidade ? ` · ${item.quantidade}` : ""}`;
    const subtitle = document.createElement("span");
    subtitle.textContent = `${item.marca}${item.fragrancia ? ` · ${item.fragrancia}` : ""}${item.extra ? ` · ${item.extra}` : ""}`;
    button.append(title, subtitle);
    button.addEventListener("click", () => selectItem(item.id));
    list.append(button);
  }
}

function updateSelectionButtons() {
  for (const kind of optionKinds) {
    const button = $(`#${selectionButtons[kind]}`);
    const value = $(`#${kind}`).value;
    const option = optionFor(kind, value, { marca: $("#marca").value });
    button.textContent = value || `Selecionar ${optionLabels[kind]}`;
    if (option?.alias) button.title = `Apelido: ${option.alias}`;
    else button.removeAttribute("title");
    button.classList.toggle("has-value", Boolean(value));
  }
}

function clearProductDependents() {
  for (const kind of ["produto", "linha", "fragrancia", "quantidade", "extra"]) $(`#${kind}`).value = "";
  $("#apelido").value = "";
  $("#categoria").value = "";
}

function clearLineDependents() {
  for (const kind of ["fragrancia"]) $(`#${kind}`).value = "";
}

function selectFieldOption(kind, option) {
  const input = $(`#${kind}`);
  const previous = input.value;
  const brandChanged = kind === "produto" && option?.scope_label && normalize($("#marca").value) !== normalize(option.scope_label);
  if (brandChanged) {
    $("#marca").value = option.scope_label;
    updateSelectionButtons();
  }
  input.value = option?.value || "";
  if (kind === "marca" && normalize(previous) !== normalize(input.value)) clearProductDependents();
  if (kind === "produto") {
    if (brandChanged || normalize(previous) !== normalize(input.value)) {
      clearLineDependents();
      $("#quantidade").value = "";
      $("#extra").value = "";
    }
    const existingItem = items.find((item) => normalize(item.marca) === normalize($("#marca").value) && normalize(item.produto) === normalize(input.value));
    $("#apelido").value = option?.alias || existingItem?.apelido || "";
    $("#categoria").value = option?.category || existingItem?.categoria || "";
  }
  if (kind === "linha" && normalize(previous) !== normalize(input.value)) clearLineDependents();
  updateSelectionButtons();
  renderStock();
}

function optionsForMenu(kind) {
  const list = options[kind] || [];
  if (kind !== "produto" || optionContext?.context === "filter" || !$("#marca").value) return list;
  const brand = normalize($("#marca").value);
  return list.filter((option) => normalize(option.scope_label) === brand || normalize(option.scope_key) === brand);
}

function openOptionMenu(kind, context = "field") {
  optionContext = { kind, context };
  editingOption = null;
  $("#optionDialogKicker").textContent = context === "filter" ? `Filtrar por ${optionLabels[kind]}` : `Escolher ${optionLabels[kind]}`;
  $("#optionDialogTitle").textContent = context === "filter" ? `Selecionar ${optionLabels[kind]}` : `Escolher ${optionLabels[kind]}`;
  $("#newOptionButton").hidden = context === "filter";
  $("#optionPickerView").hidden = false;
  $("#optionCreateForm").hidden = true;
  renderOptionChoices();
  if (!optionDialog.open) optionDialog.showModal();
}

function renderOptionChoices() {
  if (!optionContext) return;
  const { kind, context } = optionContext;
  const list = $("#optionChoices");
  list.replaceChildren();
  if (context === "filter") {
    const all = document.createElement("button");
    all.type = "button";
    all.className = "option-choice option-choice-all";
    all.textContent = kind === "produto" ? "Todos os produtos" : `Todas${kind === "marca" ? " as marcas" : kind === "linha" ? " as linhas" : " as fragrâncias"}`;
    all.addEventListener("click", () => {
      stockFilters[kind] = "";
      optionDialog.close();
      renderStock();
    });
    list.append(all);
  }
  const choices = [...optionsForMenu(kind)].sort((a, b) => text(a.value).localeCompare(text(b.value), "pt-BR", { sensitivity: "base" }));
  for (const option of choices) {
    const row = document.createElement("div");
    row.className = "option-choice-row";
    const choose = document.createElement("button");
    choose.type = "button";
    choose.className = "option-choice";
    const name = document.createElement("strong");
    name.textContent = option.value;
    choose.append(name);
    if (option.scope_label && kind === "produto") {
      const scope = document.createElement("small");
      scope.textContent = `Marca: ${option.scope_label}`;
      choose.append(scope);
    }
    if (option.alias) {
      const alias = document.createElement("small");
      alias.textContent = option.alias;
      choose.append(alias);
    }
    choose.addEventListener("click", () => {
      if (context === "filter") {
        stockFilters[kind] = option.value;
        optionDialog.close();
        renderStock();
      } else {
        selectFieldOption(kind, option);
        optionDialog.close();
      }
    });
    row.append(choose);
    if (context !== "filter") {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "option-edit";
      edit.setAttribute("aria-label", `Editar opção ${option.value}`);
      edit.textContent = "✎";
      edit.addEventListener("click", () => showOptionEditor(option));
      row.append(edit);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "option-remove";
      remove.setAttribute("aria-label", `Excluir opção ${option.value}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => deleteOption(option));
      row.append(remove);
    }
    list.append(row);
  }
  if (!choices.length) {
    const empty = document.createElement("p");
    empty.className = "option-empty";
    empty.textContent = "Nenhuma opção cadastrada.";
    list.append(empty);
  }
  const noun = kind === "marca" || kind === "linha" || kind === "fragrancia" ? "Nova" : "Novo";
  $("#newOptionButton").textContent = `+ ${noun} ${optionLabels[kind]}`;
}

function showOptionEditor(option = null) {
  if (!optionContext) return;
  editingOption = option;
  const { kind } = optionContext;
  const createForm = $("#optionCreateForm");
  $("#optionPickerView").hidden = true;
  createForm.hidden = false;
  $("#optionValueLabel").firstChild.textContent = option ? `Editar ${optionLabels[kind]} ` : `Nova ${optionLabels[kind]} `;
  $("#optionValue").value = option?.value || "";
  $("#optionValue").readOnly = false;
  $("#optionAlias").value = option?.alias || "";
  const isProduct = kind === "produto";
  $("#productCategoryLabel").hidden = !isProduct;
  $("#productImageLabel").hidden = !isProduct;
  $("#optionImagePreviewWrap").hidden = !isProduct;
  $("#optionCategory").value = option?.category || "";
  $("#optionImageFile").value = "";
  $("#optionFormMessage").textContent = "";
  pendingOptionImage = null;
  setOptionPreview(option?.image_path || "");
  $("#optionValue").focus();
}

function mergeOption(option) {
  const list = options[option.kind] || (options[option.kind] = []);
  const key = normalize(option.value);
  const scope = option.kind === "produto" ? normalize(option.scope_label || option.scope_key) : "";
  const index = list.findIndex((item) => normalize(item.value) === key &&
    (option.kind !== "produto" || normalize(item.scope_label || item.scope_key) === scope));
  if (index >= 0) list[index] = option;
  else list.push(option);
}

function removeOptionFromState(option) {
  const list = options[option.kind] || [];
  const key = normalize(option.value);
  const scope = option.kind === "produto" ? normalize(option.scope_label || option.scope_key) : "";
  options[option.kind] = list.filter((item) => normalize(item.value) !== key ||
    (option.kind === "produto" && normalize(item.scope_label || item.scope_key) !== scope));
  if (option.kind === "marca") {
    const brand = normalize(option.value);
    options.produto = options.produto.filter((item) => normalize(item.scope_label || item.scope_key) !== brand);
  }
}

function renameOptionInState(previous, saved) {
  const kind = previous.kind;
  const oldValue = normalize(previous.value);
  const oldBrand = normalize(previous.scope_label || previous.scope_key);
  if (kind === "marca") {
    for (const item of items) if (normalize(item.marca) === oldValue) item.marca = saved.value;
    for (const option of options.produto) {
      if (normalize(option.scope_label || option.scope_key) === oldValue) {
        option.scope_label = saved.value;
        option.scope_key = normalize(saved.value);
      }
    }
  } else if (kind === "produto") {
    for (const item of items) {
      if (normalize(item.marca) === oldBrand && normalize(item.produto) === oldValue) {
        item.produto = saved.value;
        item.apelido = saved.alias || "";
        item.categoria = saved.category || "";
        item.imagem_path = saved.image_path || item.imagem_path;
      }
    }
  } else {
    for (const item of items) if (normalize(item[kind]) === oldValue) item[kind] = saved.value;
  }
  if (stockFilters[kind] && normalize(stockFilters[kind]) === oldValue) stockFilters[kind] = saved.value;
  removeOptionFromState(previous);
  mergeOption(saved);
  updateSelectionButtons();
  renderStock();
  renderPicker();
}

function updateEditedFormSelection(previous, saved) {
  const kind = previous.kind;
  const oldValue = normalize(previous.value);
  if (kind === "marca" && normalize($("#marca").value) === oldValue) $("#marca").value = saved.value;
  else if (kind === "produto" && normalize($("#marca").value) === normalize(previous.scope_label) && normalize($("#produto").value) === oldValue) {
    $("#produto").value = saved.value;
    $("#apelido").value = saved.alias || "";
    $("#categoria").value = saved.category || "";
  } else if (!(["marca", "produto"].includes(kind)) && normalize($(`#${kind}`).value) === oldValue) {
    $(`#${kind}`).value = saved.value;
  }
  updateSelectionButtons();
}

async function deleteOption(option) {
  const matches = items.filter((item) => option.kind === "marca"
    ? normalize(item.marca) === normalize(option.value)
    : option.kind === "produto"
      ? normalize(item.marca) === normalize(option.scope_label) && normalize(item.produto) === normalize(option.value)
      : normalize(item[option.kind]) === normalize(option.value));
  const isBrand = option.kind === "marca";
  const warning = matches.length
    ? `\n\n${matches.length} ficha(s) de estoque${isBrand ? ` e ${options.produto.filter((product) => normalize(product.scope_label || product.scope_key) === normalize(option.value)).length} Produto(s) dessa Marca` : ""} também serão excluídas.`
    : isBrand && options.produto.some((product) => normalize(product.scope_label || product.scope_key) === normalize(option.value))
      ? `\n\nOs Produtos cadastrados nesta Marca também serão removidos.`
      : "";
  if (!confirm(`Excluir a opção “${option.value}”?${warning}\n\nEssa ação não pode ser desfeita.`)) return;
  try {
    const result = await api("/api/admin/options", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: option.kind, value: option.value, brand: option.scope_label || "" })
    });
    removeOptionFromState(option);
    const removedIds = new Set(matches.map((item) => item.id));
    items = items.filter((item) => !removedIds.has(item.id));
    if (selectedId && removedIds.has(selectedId)) newItem();
    if (stockFilters[option.kind] && normalize(stockFilters[option.kind]) === normalize(option.value)) stockFilters[option.kind] = "";
    if (option.kind === "marca" && normalize($("#marca").value) === normalize(option.value)) {
      $("#marca").value = "";
      clearProductDependents();
    } else if (option.kind === "produto" && normalize($("#marca").value) === normalize(option.scope_label) && normalize($("#produto").value) === normalize(option.value)) {
      clearProductDependents();
    } else if (option.kind !== "marca" && option.kind !== "produto" && normalize($(`#${option.kind}`).value) === normalize(option.value)) {
      $(`#${option.kind}`).value = "";
    }
    updateSelectionButtons();
    renderStock();
    renderPicker();
    renderOptionChoices();
    const count = Number(result.deletedItems || 0);
    showToast(count ? `Opção excluída. ${count} ficha(s) de estoque removida(s).` : "Opção excluída.");
  } catch (error) { showToast(error.message); }
}

async function saveOption(event) {
  event.preventDefault();
  if (!optionContext) return;
  const { kind, context } = optionContext;
  const previousOption = editingOption;
  const value = $("#optionValue").value.trim();
  if (!value) { showToast("Informe o nome da opção."); return; }
  const brand = kind === "produto" ? (editingOption?.scope_label || $("#marca").value.trim()) : "";
  if (kind === "produto" && !brand) { showToast("Escolha uma Marca antes de cadastrar um Produto."); return; }
  const saveButton = $("#optionCreateForm").querySelector("[type='submit']");
  saveButton.disabled = true;
  const wasEditing = Boolean(editingOption);
  try {
    let saved = await api("/api/admin/options", {
      method: wasEditing ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, value, old_value: previousOption?.value || "", old_brand: previousOption?.scope_label || "",
        alias: $("#optionAlias").value.trim(), brand,
        category: kind === "produto" ? $("#optionCategory").value.trim() : "" })
    });
    if (wasEditing) {
      renameOptionInState(previousOption, saved);
      updateEditedFormSelection(previousOption, saved);
      editingOption = saved;
    } else {
      mergeOption(saved);
      if (context === "field") selectFieldOption(kind, saved);
    }
    if (pendingOptionImage) {
      const payload = new FormData();
      payload.set("kind", kind);
      payload.set("brand", brand);
      payload.set("value", value);
      payload.set("image", pendingOptionImage);
      const uploaded = await api("/api/admin/options/image", { method: "POST", body: payload });
      const withImage = { ...saved, image_path: uploaded.imagem_path };
      if (wasEditing) renameOptionInState(saved, withImage);
      else mergeOption(withImage);
      saved = withImage;
    }
    pendingOptionImage = null;
    if (kind === "produto") setOptionPreview(saved.image_path || "");
    $("#optionCreateForm").hidden = true;
    $("#optionPickerView").hidden = false;
    renderOptionChoices();
    renderStock();
    optionDialog.close();
    showToast(wasEditing ? "Opção atualizada." : "Opção cadastrada.");
    editingOption = null;
  } catch (error) { showToast(error.message); }
  finally { saveButton.disabled = false; }
}

function setOptionPreview(path) {
  if (optionImageObjectUrl) URL.revokeObjectURL(optionImageObjectUrl);
  optionImageObjectUrl = "";
  const image = $("#optionImagePreview");
  const placeholder = $("#optionImagePlaceholder");
  if (!path) {
    image.removeAttribute("src");
    image.hidden = true;
    placeholder.hidden = false;
    return;
  }
  image.src = /^blob:/i.test(path) ? path : publicImagePath(path);
  image.hidden = false;
  placeholder.hidden = true;
}

function selectItem(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item) return;
  selectedId = item.id;
  $("#formTitle").textContent = "Editar produto";
  $("#deleteProduct").hidden = false;
  $("#formMessage").textContent = "";
  for (const field of itemFields) {
    const elementId = field === "validade_min" ? "validadeMin" : field === "validade_max" ? "validadeMax" : field;
    const value = text(item[field]);
    $(`#${elementId}`).value = field.startsWith("validade_") ? monthFromStorage(value) : value;
  }
  const productOption = optionFor("produto", item.produto, { marca: item.marca });
  if (productOption) {
    $("#apelido").value = productOption.alias || item.apelido || "";
    $("#categoria").value = productOption.category || item.categoria || "";
  }
  $("#itemId").value = item.id;
  updateSelectionButtons();
  renderPicker();
}

function newItem() {
  selectedId = "";
  form.reset();
  $("#itemId").value = "";
  $("#unidades").value = "0";
  $("#formTitle").textContent = "Novo produto";
  $("#deleteProduct").hidden = true;
  $("#formMessage").textContent = "";
  updateSelectionButtons();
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
    validade_min: monthToStorage($("#validadeMin").value),
    validade_max: monthToStorage($("#validadeMax").value)
  };
}

function replaceItem(saved) {
  const index = items.findIndex((item) => item.id === saved.id);
  if (index >= 0) items[index] = saved;
  else items.unshift(saved);
  for (const kind of optionKinds) {
    const value = saved[kind];
    if (!value) continue;
    mergeOption({ kind, value, alias: kind === "produto" ? saved.apelido : "",
      scope_label: kind === "produto" ? saved.marca : "", scope_key: kind === "produto" ? normalize(saved.marca) : "",
      category: kind === "produto" ? saved.categoria : "", image_path: kind === "produto" ? saved.imagem_path : "" });
  }
  renderStock();
  renderPicker();
  updateSelectionButtons();
}

async function submitProduct(event) {
  event.preventDefault();
  const record = formRecord();
  for (const kind of ["marca", "produto", "linha"]) {
    if (!record[kind]) { showToast(`Selecione uma ${optionLabels[kind]}.`); $(`#${selectionButtons[kind]}`).focus(); return; }
  }
  if (!Number.isInteger(Number(record.unidades)) || Number(record.unidades) < 0) {
    showToast("Unidades deve ser um número inteiro igual ou maior que zero.");
    $("#unidades").focus();
    return;
  }
  const id = $("#itemId").value;
  const method = id ? "PUT" : "POST";
  const path = id ? `/api/admin/items/${encodeURIComponent(id)}` : "/api/admin/items";
  const saveButton = form.querySelector("[type='submit']");
  saveButton.disabled = true;
  try {
    const saved = await api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(record) });
    replaceItem(saved);
    selectedId = saved.id;
    $("#itemId").value = saved.id;
    $("#formTitle").textContent = "Editar produto";
    $("#deleteProduct").hidden = false;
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
  const questions = ["Isso irá limpar todo o estoque atual, tem certeza?", "Não tem como reverter essa ação, continuar?", "Última chance!"];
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

function headerKey(value) { return normalize(value).replace(/[^a-z0-9]/g, ""); }
function valueAt(row, index) { return index < 0 ? "" : text(row[index]).trim(); }

function findHeader(headers, ...names) {
  for (const name of names) {
    const index = headers.indexOf(headerKey(name));
    if (index >= 0) return index;
  }
  return -1;
}

function optionKindFromLabel(value) {
  const key = headerKey(value);
  const map = { marca: "marca", produto: "produto", linha: "linha", fragrancia: "fragrancia",
    quantidade: "quantidade", quantidadetamanho: "quantidade", extra: "extra" };
  return map[key] || "";
}

async function importWorkbook(file) {
  if (typeof XLSX === "undefined") throw new Error("Biblioteca de planilhas indisponível; recarregue a página com conexão à internet.");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: false, raw: false });
  const stockSheetName = workbook.SheetNames.find((name) => headerKey(name) === "estoque") || workbook.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[stockSheetName], { header: 1, defval: "", raw: false, blankrows: false });
  if (!rows.length) throw new Error("A planilha não contém linhas.");
  const headers = rows[0].map(headerKey);
  const ix = {
    marca: findHeader(headers, "Marca"), alias_marca: findHeader(headers, "Apelido Marca"),
    produto: findHeader(headers, "Produto"), alias_produto: findHeader(headers, "Apelido Produto", "Apelido"),
    linha: findHeader(headers, "Linha"), alias_linha: findHeader(headers, "Apelido Linha"),
    fragrancia: findHeader(headers, "Fragrância"), alias_fragrancia: findHeader(headers, "Apelido Fragrância"),
    extra: findHeader(headers, "Extra"), alias_extra: findHeader(headers, "Apelido Extra"),
    categoria: findHeader(headers, "Categoria do Produto", "Categoria"),
    quantidade: findHeader(headers, "Quantidade / Tamanho", "Quantidade", "Tamanho"),
    alias_quantidade: findHeader(headers, "Apelido Quantidade / Tamanho", "Apelido Quantidade"),
    unidades: findHeader(headers, "Unidades"),
    validade_min: findHeader(headers, "Validade Mínima (MM/AAAA)", "Validade Mínima (Mês/Ano)", "Validade Mínima", "Validade Min"),
    validade_max: findHeader(headers, "Validade Máxima (MM/AAAA)", "Validade Máxima (Mês/Ano)", "Validade Máxima", "Validade Max"),
    imagem_path: findHeader(headers, "Imagem do Produto", "Imagem")
  };
  const missing = ["marca", "produto", "linha", "unidades"].filter((field) => ix[field] < 0);
  if (missing.length) throw new Error(`A planilha precisa incluir: ${missing.join(", ")}.`);
  const records = rows.slice(1).map((row) => {
    const record = {};
    for (const field of Object.keys(ix)) record[field] = valueAt(row, ix[field]);
    return record;
  }).filter((record) => record.marca || record.produto || record.linha);
  if (!records.length) throw new Error("Nenhum produto encontrado na planilha.");

  const optionMap = new Map();
  const addOption = (kind, value, alias = "", brand = "", category = "", image = "") => {
    value = text(value).trim();
    if (!value) return;
    const scope = kind === "produto" ? normalize(brand) : "";
    const key = `${kind}\u0000${scope}\u0000${normalize(value)}`;
    const previous = optionMap.get(key) || {};
    optionMap.set(key, { kind, value, alias: alias || previous.alias || "", brand: brand || previous.brand || "",
      category: category || previous.category || "", image_path: image || previous.image_path || "" });
  };
  for (const record of records) {
    addOption("marca", record.marca, record.alias_marca);
    addOption("produto", record.produto, record.alias_produto, record.marca, record.categoria, record.imagem_path);
    addOption("linha", record.linha, record.alias_linha);
    addOption("fragrancia", record.fragrancia, record.alias_fragrancia);
    addOption("quantidade", record.quantidade, record.alias_quantidade);
    addOption("extra", record.extra, record.alias_extra);
    record.apelido = record.alias_produto;
  }

  const optionsSheetName = workbook.SheetNames.find((name) => headerKey(name) === "opcoes");
  if (optionsSheetName) {
    const optionRows = XLSX.utils.sheet_to_json(workbook.Sheets[optionsSheetName], { header: 1, defval: "", raw: false, blankrows: false });
    if (optionRows.length > 1) {
      const optionHeaders = optionRows[0].map(headerKey);
      const oi = {
        kind: findHeader(optionHeaders, "Tipo"), value: findHeader(optionHeaders, "Valor"),
        alias: findHeader(optionHeaders, "Apelido"), brand: findHeader(optionHeaders, "Marca vinculada"),
        category: findHeader(optionHeaders, "Categoria do Produto"), image: findHeader(optionHeaders, "Imagem do Produto")
      };
      for (const row of optionRows.slice(1)) {
        const kind = optionKindFromLabel(valueAt(row, oi.kind));
        if (!optionKinds.includes(kind)) continue;
        addOption(kind, valueAt(row, oi.value), valueAt(row, oi.alias), valueAt(row, oi.brand), valueAt(row, oi.category), valueAt(row, oi.image));
      }
    }
  }

  const optionRecords = [...optionMap.values()];
  const totalUnits = records.reduce((sum, record) => sum + (Number(String(record.unidades || "0").replace(",", ".")) || 0), 0);
  const mode = await chooseImportMode(records.length, totalUnits);
  if (!["add", "overwrite"].includes(mode)) return;
  if (mode === "overwrite" && !await confirmDestructiveAction("overwrite")) return;
  const result = await api("/api/admin/import", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, records, options: optionRecords, hasOptionsSheet: Boolean(optionsSheetName) })
  });
  if (mode === "overwrite") {
    stockFilters = { marca: "", produto: "", linha: "", fragrancia: "" };
    $("#globalSearch").value = "";
    $("#stockFilter").value = "all";
  }
  const loaded = await loadItems();
  const visibleUnits = items.reduce((sum, item) => sum + currentUnits(item), 0);
  const databaseUnits = Number(result.databaseUnits);
  const importedUnits = Number(result.importedUnits);
  const databaseProducts = Number(result.databaseProducts);
  const snapshotMismatch = mode === "overwrite" && (databaseUnits !== importedUnits || Number(result.products) !== databaseProducts);
  const invalidAddCount = mode === "add" && databaseProducts < Number(result.products);
  if (!loaded || !Number.isFinite(databaseUnits) || !Number.isFinite(importedUnits) || importedUnits !== totalUnits ||
      snapshotMismatch || invalidAddCount || items.length !== databaseProducts || visibleUnits !== databaseUnits) {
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
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp", lastModified: Date.now() });
}

function exportWorkbook() {
  if (typeof XLSX === "undefined") { showToast("Biblioteca de planilhas indisponível."); return; }
  const stockHeaders = ["Marca", "Produto", "Linha", "Fragrância", "Extra", "Quantidade / Tamanho", "Unidades", "Validade Mínima (Mês/Ano)", "Validade Máxima (Mês/Ano)"];
  const stockRows = [stockHeaders, ...items.map((item) => {
    return [item.marca, item.produto, item.linha, item.fragrancia, item.extra, item.quantidade,
      item.unidades, item.validade_min, item.validade_max];
  })];
  const stockSheet = XLSX.utils.aoa_to_sheet(stockRows);
  for (let rowIndex = 1; rowIndex < stockRows.length; rowIndex += 1) {
    for (const columnIndex of [7, 8]) {
      const cellAddress = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
      const cell = stockSheet[cellAddress];
      if (cell) { cell.t = "s"; cell.z = "@"; }
    }
  }
  stockSheet["!cols"] = stockHeaders.map((header) => ({ wch: Math.max(18, Math.min(30, header.length + 5)) }));
  const optionHeaders = ["Tipo", "Valor", "Apelido", "Marca vinculada", "Categoria do Produto", "Imagem do Produto"];
  const optionRows = [optionHeaders];
  for (const kind of optionKinds) {
    for (const option of options[kind] || []) {
      optionRows.push([optionLabels[kind], option.value, option.alias || "", option.scope_label || "", option.category || "", option.image_path || ""]);
    }
  }
  const optionSheet = XLSX.utils.aoa_to_sheet(optionRows);
  optionSheet["!cols"] = optionHeaders.map((header) => ({ wch: Math.max(18, Math.min(30, header.length + 5)) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, stockSheet, "Estoque");
  XLSX.utils.book_append_sheet(workbook, optionSheet, "Opções");
  XLSX.writeFile(workbook, `rosany-estoque-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function loadItems() {
  try {
    items = await api("/api/admin/items");
    options = await api("/api/admin/options");
    for (const kind of optionKinds) if (!Array.isArray(options[kind])) options[kind] = [];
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
$("#stockFilter").addEventListener("change", renderStock);
$("#productSearch").addEventListener("input", renderPicker);
for (const button of document.querySelectorAll(".filter-choice")) button.addEventListener("click", () => openOptionMenu(button.dataset.filter, "filter"));
for (const button of document.querySelectorAll(".option-select")) button.addEventListener("click", () => openOptionMenu(button.dataset.optionKind));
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
$("#closeOptionDialog").addEventListener("click", () => optionDialog.close());
$("#newOptionButton").addEventListener("click", () => showOptionEditor());
$("#cancelOptionForm").addEventListener("click", () => {
  editingOption = null;
  pendingOptionImage = null;
  setOptionPreview("");
  $("#optionCreateForm").hidden = true;
  $("#optionPickerView").hidden = false;
  renderOptionChoices();
});
$("#optionCreateForm").addEventListener("submit", saveOption);
optionDialog.addEventListener("close", () => {
  if (optionImageObjectUrl) URL.revokeObjectURL(optionImageObjectUrl);
  optionImageObjectUrl = "";
  pendingOptionImage = null;
});
$("#optionImageFile").addEventListener("change", async (event) => {
  const chosen = event.target.files?.[0];
  if (!chosen) return;
  try {
    pendingOptionImage = await optimizeImage(chosen);
    if (optionImageObjectUrl) URL.revokeObjectURL(optionImageObjectUrl);
    optionImageObjectUrl = URL.createObjectURL(pendingOptionImage);
    $("#optionImagePreview").src = optionImageObjectUrl;
    $("#optionImagePreview").hidden = false;
    $("#optionImagePlaceholder").hidden = true;
    $("#optionFormMessage").textContent = "Imagem preparada para o Produto.";
  } catch (error) { pendingOptionImage = null; event.target.value = ""; showToast(error.message); }
});

updateSelectionButtons();
loadItems();
