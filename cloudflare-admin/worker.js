import { createRemoteJWKSet, jwtVerify } from "jose";

const FIELDS = [
  "marca", "produto", "apelido", "linha", "fragrancia", "extra", "categoria",
  "quantidade", "unidades", "validade_min", "validade_max", "imagem_path"
];
const INVENTORY_FIELDS = new Set(["unidades", "validade_min", "validade_max"]);
const OPTION_KINDS = new Set(["marca", "produto", "linha", "fragrancia", "quantidade", "extra"]);
const PRIVATE_PREFIX = "/api/admin/";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
let accessJwks;
let accessJwksUrl = "";
let optionsSchemaReady = false;

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function normalize(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function matchKey(item) {
  return JSON.stringify([item.marca, item.produto, item.linha, item.fragrancia, item.extra, item.quantidade].map(normalize));
}

function optionKey(value) {
  return normalize(value).replace(/\s+/g, " ");
}

async function ensureOptionsSchema(env) {
  if (optionsSchemaReady) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS catalog_options (
    kind TEXT NOT NULL,
    scope_key TEXT NOT NULL DEFAULT '',
    scope_label TEXT NOT NULL DEFAULT '',
    value_key TEXT NOT NULL,
    value TEXT NOT NULL,
    alias TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (kind, scope_key, value_key)
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS catalog_options_by_kind ON catalog_options (kind, value COLLATE NOCASE)").run();
  optionsSchemaReady = true;
}

function cleanOption(source) {
  const kind = String(source?.kind || "").trim().toLocaleLowerCase("pt-BR");
  const value = String(source?.value || "").trim();
  const brand = String(source?.brand || source?.scope_label || "").trim();
  if (!OPTION_KINDS.has(kind)) throw new Error("Tipo de opção inválido.");
  if (!value) throw new Error("Informe o nome da opção.");
  if (kind === "produto" && !brand) throw new Error("Escolha uma Marca para vincular o Produto.");
  return {
    kind, value, value_key: optionKey(value),
    scope_key: kind === "produto" ? optionKey(brand) : "",
    scope_label: kind === "produto" ? brand : "",
    alias: String(source?.alias || "").trim(),
    category: kind === "produto" ? String(source?.category || "").trim() : "",
    image_path: kind === "produto" ? String(source?.image_path || "").trim() : ""
  };
}

function optionUpsert(env, option, preserveBlank = false) {
  const aliasUpdate = preserveBlank
    ? "CASE WHEN excluded.alias<>'' THEN excluded.alias ELSE catalog_options.alias END"
    : "excluded.alias";
  const categoryUpdate = preserveBlank
    ? "CASE WHEN excluded.category<>'' THEN excluded.category ELSE catalog_options.category END"
    : "CASE WHEN excluded.kind='produto' THEN excluded.category ELSE catalog_options.category END";
  return env.DB.prepare(`INSERT INTO catalog_options
    (kind, scope_key, scope_label, value_key, value, alias, category, image_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(kind, scope_key, value_key) DO UPDATE SET
      scope_label=excluded.scope_label, value=excluded.value, alias=${aliasUpdate},
      category=${categoryUpdate},
      image_path=CASE WHEN excluded.kind='produto' AND excluded.image_path<>'' THEN excluded.image_path ELSE catalog_options.image_path END,
      updated_at=CURRENT_TIMESTAMP`)
    .bind(option.kind, option.scope_key, option.scope_label, option.value_key, option.value,
      option.alias, option.category, option.image_path);
}

async function syncOptionsFromItems(env, rows, updateExisting = false) {
  const unique = new Map();
  for (const item of rows) {
    const values = [
      { kind: "marca", value: item.marca },
      { kind: "produto", value: item.produto, brand: item.marca, alias: item.apelido, category: item.categoria, image_path: item.imagem_path },
      { kind: "linha", value: item.linha },
      { kind: "fragrancia", value: item.fragrancia },
      { kind: "quantidade", value: item.quantidade },
      { kind: "extra", value: item.extra }
    ];
    for (const source of values) {
      if (!String(source.value || "").trim()) continue;
      const option = cleanOption(source);
      const key = `${option.kind}\u0000${option.scope_key}\u0000${option.value_key}`;
      const previous = unique.get(key);
      unique.set(key, previous ? {
        ...previous,
        alias: option.alias || previous.alias,
        category: option.category || previous.category,
        image_path: option.image_path || previous.image_path
      } : option);
    }
  }
  const statements = [...unique.values()].map((option) => updateExisting
    ? optionUpsert(env, option, true)
    : env.DB.prepare(`INSERT INTO catalog_options
      (kind, scope_key, scope_label, value_key, value, alias, category, image_path)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(kind, scope_key, value_key) DO UPDATE SET
        scope_label=excluded.scope_label, value=excluded.value,
        alias=CASE WHEN catalog_options.alias='' THEN excluded.alias ELSE catalog_options.alias END,
        category=CASE WHEN catalog_options.category='' THEN excluded.category ELSE catalog_options.category END,
        image_path=CASE WHEN catalog_options.image_path='' THEN excluded.image_path ELSE catalog_options.image_path END`)
      .bind(option.kind, option.scope_key, option.scope_label, option.value_key, option.value, option.alias, option.category, option.image_path));
  for (let start = 0; start < statements.length; start += 500) await env.DB.batch(statements.slice(start, start + 500));
}

async function listOptions(env) {
  await ensureOptionsSchema(env);
  const itemsResult = await env.DB.prepare("SELECT * FROM catalog_items").all();
  await syncOptionsFromItems(env, itemsResult.results || []);
  const result = await env.DB.prepare("SELECT * FROM catalog_options ORDER BY kind COLLATE NOCASE, value COLLATE NOCASE").all();
  const grouped = Object.fromEntries([...OPTION_KINDS].map((kind) => [kind, []]));
  for (const row of result.results || []) grouped[row.kind]?.push(row);
  return grouped;
}

function optionHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function optionUsedByItem(item, option) {
  if (option.kind === "marca") return optionKey(item.marca) === option.value_key;
  if (option.kind === "produto") return optionKey(item.marca) === option.scope_key && optionKey(item.produto) === option.value_key;
  return optionKey(item[option.kind]) === option.value_key;
}

async function renameOption(env, source) {
  await ensureOptionsSchema(env);
  const kind = String(source?.kind || "").trim().toLocaleLowerCase("pt-BR");
  const oldValue = String(source?.old_value || "").trim();
  const oldBrand = String(source?.old_brand || "").trim();
  const currentInput = cleanOption({ kind, value: oldValue, brand: oldBrand });
  const current = await env.DB.prepare(`SELECT * FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?`)
    .bind(currentInput.kind, currentInput.scope_key, currentInput.value_key).first();
  if (!current) throw optionHttpError(404, "A opção que você tentou editar não existe mais.");

  const updated = cleanOption({
    kind, value: source?.value, brand: kind === "produto" ? current.scope_label : "",
    alias: source?.alias, category: source?.category, image_path: current.image_path
  });
  const identityChanged = current.value_key !== updated.value_key || current.scope_key !== updated.scope_key;
  if (identityChanged) {
    const duplicate = await env.DB.prepare(`SELECT 1 FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?`)
      .bind(updated.kind, updated.scope_key, updated.value_key).first();
    if (duplicate) throw optionHttpError(409, `Já existe uma opção “${updated.value}” neste tipo.`);
  }

  const result = await env.DB.prepare("SELECT * FROM catalog_items").all();
  const allItems = result.results || [];
  const targetItems = allItems.filter((item) => optionUsedByItem(item, current));
  const targetIds = new Set(targetItems.map((item) => item.id));
  const field = kind === "marca" ? "marca" : kind === "produto" ? "produto" : kind;
  const occupiedKeys = new Set(allItems.filter((item) => !targetIds.has(item.id)).map((item) => item.match_key));
  const planned = [];
  for (const item of targetItems) {
    const next = { ...item, [field]: updated.value };
    const nextKey = matchKey(next);
    if (occupiedKeys.has(nextKey)) {
      throw optionHttpError(409, "Essa alteração faria dois registros do estoque ficarem iguais. Ajuste as fichas afetadas antes de renomear.");
    }
    occupiedKeys.add(nextKey);
    planned.push({ item, next, nextKey });
  }

  const statements = [];
  if (kind === "marca" && current.value !== updated.value) {
    const products = await env.DB.prepare("SELECT * FROM catalog_options WHERE kind='produto'").all();
    const childProducts = (products.results || []).filter((option) => option.scope_key === current.value_key);
    if (current.value_key !== updated.value_key) {
      const targetProductKeys = new Set(childProducts.map((option) => option.value_key));
      const collisions = (products.results || []).some((option) => option.scope_key === updated.value_key && targetProductKeys.has(option.value_key));
      if (collisions) throw optionHttpError(409, "Já existe um Produto com esse nome na Marca de destino.");
      statements.push(env.DB.prepare("UPDATE catalog_options SET scope_key=?, scope_label=?, updated_at=CURRENT_TIMESTAMP WHERE kind='produto' AND scope_key=?")
        .bind(updated.value_key, updated.value, current.value_key));
    } else {
      statements.push(env.DB.prepare("UPDATE catalog_options SET scope_label=?, updated_at=CURRENT_TIMESTAMP WHERE kind='produto' AND scope_key=?")
        .bind(updated.value, current.value_key));
    }
  }
  if (identityChanged) {
    statements.push(env.DB.prepare("DELETE FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?")
      .bind(current.kind, current.scope_key, current.value_key));
  }
  statements.push(optionUpsert(env, updated));
  for (const { item, next, nextKey } of planned) {
    if (kind === "produto") {
      statements.push(env.DB.prepare(`UPDATE catalog_items SET match_key=?, produto=?, apelido=?, categoria=?, imagem_path=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
        .bind(nextKey, updated.value, updated.alias, updated.category, updated.image_path, item.id));
    } else {
      statements.push(env.DB.prepare(`UPDATE catalog_items SET match_key=?, ${field}=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
        .bind(nextKey, updated.value, item.id));
    }
  }
  await env.DB.batch(statements);
  return { ...updated };
}

async function deleteOption(env, source) {
  await ensureOptionsSchema(env);
  const option = cleanOption(source);
  const existing = await env.DB.prepare("SELECT * FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?")
    .bind(option.kind, option.scope_key, option.value_key).first();
  if (!existing) throw optionHttpError(404, "A opção já foi removida.");
  const [itemsResult, productsResult] = await Promise.all([
    env.DB.prepare("SELECT * FROM catalog_items").all(),
    option.kind === "marca" ? env.DB.prepare("SELECT * FROM catalog_options WHERE kind='produto' AND scope_key=?").bind(existing.value_key).all() : Promise.resolve({ results: [] })
  ]);
  const affectedItems = (itemsResult.results || []).filter((item) => option.kind === "marca"
    ? optionKey(item.marca) === existing.value_key
    : optionUsedByItem(item, existing));
  const affectedIds = affectedItems.map((item) => item.id);
  const statements = [];
  for (let start = 0; start < affectedIds.length; start += 80) {
    const ids = affectedIds.slice(start, start + 80);
    statements.push(env.DB.prepare(`DELETE FROM catalog_items WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids));
  }
  if (option.kind === "marca") {
    statements.push(env.DB.prepare("DELETE FROM catalog_options WHERE kind='produto' AND scope_key=?").bind(existing.value_key));
  }
  statements.push(env.DB.prepare("DELETE FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?")
    .bind(existing.kind, existing.scope_key, existing.value_key));
  await env.DB.batch(statements);
  return { deleted: true, deletedItems: affectedIds.length, deletedProducts: (productsResult.results || []).length };
}

async function decorateItems(env, rows) {
  await ensureOptionsSchema(env);
  const result = await env.DB.prepare("SELECT * FROM catalog_options WHERE kind='produto'").all();
  const products = new Map((result.results || []).map((option) => [`${option.scope_key}\u0000${option.value_key}`, option]));
  return rows.map((item) => {
    const product = products.get(`${optionKey(item.marca)}\u0000${optionKey(item.produto)}`);
    return product ? { ...item, apelido: product.alias, categoria: product.category, imagem_path: product.image_path || item.imagem_path } : item;
  });
}

function legacyMatchKey(item) {
  return JSON.stringify([item.marca, item.produto, item.linha, item.fragrancia, item.extra].map(normalize));
}

function cleanItem(source, previous = {}) {
  const item = {};
  for (const field of FIELDS) item[field] = String(source?.[field] ?? previous[field] ?? "").trim();
  const unitsText = item.unidades.replace(",", ".");
  const units = unitsText === "" ? 0 : Number(unitsText);
  if (!Number.isInteger(units) || units < 0) throw new Error("Unidades deve ser um número inteiro igual ou maior que zero.");
  item.unidades = units;
  item.validade_min = validDate(item.validade_min);
  item.validade_max = validDate(item.validade_max);
  const min = item.validade_min.match(/^(\d{2})\/(\d{4})$/);
  const max = item.validade_max.match(/^(\d{2})\/(\d{4})$/);
  if (min && max && Number(max[2]) * 12 + Number(max[1]) < Number(min[2]) * 12 + Number(min[1])) {
    throw new Error("Validade Máxima não pode ser anterior à Validade Mínima.");
  }
  item.match_key = matchKey(item);
  if (!item.marca || !item.produto || !item.linha) {
    throw new Error("Marca, Produto e Linha são campos obrigatórios.");
  }
  return item;
}

function validDate(value) {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  const br = normalized.match(/^(\d{1,2})\/(\d{4})$/);
  const iso = normalized.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (!br && !iso) throw new Error("Validade deve usar o formato mês/ano (MM/AAAA).");
  const month = Number(br ? br[1] : iso[2]);
  if (month < 1 || month > 12) throw new Error("O mês de validade deve ficar entre 01 e 12.");
  const year = br ? br[2] : iso[1];
  return `${String(month).padStart(2, "0")}/${year}`;
}

async function requireAdmin(request, env) {
  const teamDomain = String(env.ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, "");
  const audience = String(env.ACCESS_AUD || "").trim();
  const allowedEmails = String(env.ADMIN_EMAIL || "")
    .split(/[;,\n]+/)
    .map(normalize)
    .filter(Boolean);
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!teamDomain || !audience || !allowedEmails.length || allowedEmails.some(email => email.startsWith("preencher")) || !token) return null;

  try {
    const domainUrl = new URL(teamDomain);
    if (domainUrl.protocol !== "https:" || !domainUrl.hostname.endsWith(".cloudflareaccess.com") ||
      domainUrl.port || domainUrl.pathname !== "/" || domainUrl.username || domainUrl.password ||
      domainUrl.search || domainUrl.hash) return null;
    const jwksUrl = new URL("/cdn-cgi/access/certs", domainUrl);
    if (accessJwksUrl !== jwksUrl.href) {
      accessJwks = createRemoteJWKSet(jwksUrl);
      accessJwksUrl = jwksUrl.href;
    }
    const { payload } = await jwtVerify(token, accessJwks, { issuer: teamDomain, audience });
    const email = normalize(payload.email);
    return email && allowedEmails.includes(email) ? { email } : null;
  } catch {
    return null;
  }
}

async function findItem(env, id) {
  return env.DB.prepare("SELECT * FROM catalog_items WHERE id = ?").bind(id).first();
}

function dbValues(item) {
  return [item.match_key, item.marca, item.produto, item.apelido, item.linha, item.fragrancia, item.extra,
    item.categoria, item.quantidade, item.unidades, item.validade_min, item.validade_max, item.imagem_path];
}

async function saveItem(env, source, id = "") {
  const previous = id ? await findItem(env, id) : null;
  if (id && !previous) return null;
  const item = cleanItem(source, previous || {});
  const values = dbValues(item);
  if (previous) {
    await env.DB.prepare(`UPDATE catalog_items SET
      match_key=?, marca=?, produto=?, apelido=?, linha=?, fragrancia=?, extra=?, categoria=?, quantidade=?,
      unidades=?, validade_min=?, validade_max=?, imagem_path=?, atualizado_em=CURRENT_TIMESTAMP
      WHERE id=?`).bind(...values, id).run();
    const saved = { id, ...item };
    await syncOptionsFromItems(env, [saved], true);
    const product = await env.DB.prepare(`SELECT * FROM catalog_options WHERE kind='produto' AND scope_key=? AND value_key=?`)
      .bind(optionKey(saved.marca), optionKey(saved.produto)).first();
    return product ? { ...saved, apelido: product.alias, categoria: product.category, imagem_path: product.image_path || saved.imagem_path } : saved;
  }
  const newId = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO catalog_items
    (id, match_key, marca, produto, apelido, linha, fragrancia, extra, categoria, quantidade, unidades,
     validade_min, validade_max, imagem_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_key) DO UPDATE SET
      marca=excluded.marca, produto=excluded.produto, apelido=excluded.apelido, linha=excluded.linha,
      fragrancia=excluded.fragrancia, extra=excluded.extra, categoria=excluded.categoria,
      quantidade=excluded.quantidade, unidades=excluded.unidades,
      validade_min=excluded.validade_min, validade_max=excluded.validade_max,
      imagem_path=excluded.imagem_path, atualizado_em=CURRENT_TIMESTAMP`)
    .bind(newId, ...values).run();
  const saved = await env.DB.prepare("SELECT * FROM catalog_items WHERE match_key=?").bind(item.match_key).first();
  await syncOptionsFromItems(env, saved ? [saved] : [], true);
  const product = saved ? await env.DB.prepare(`SELECT * FROM catalog_options WHERE kind='produto' AND scope_key=? AND value_key=?`)
    .bind(optionKey(saved.marca), optionKey(saved.produto)).first() : null;
  return product ? { ...saved, apelido: product.alias, categoria: product.category, imagem_path: product.image_path || saved.imagem_path } : saved;
}

async function saveImport(env, payload) {
  await ensureOptionsSchema(env);
  const mode = Array.isArray(payload) ? "add" : String(payload?.mode || "");
  const records = Array.isArray(payload) ? payload : payload?.records;
  const optionSources = Array.isArray(payload?.options) ? payload.options : [];
  const replaceOptions = Boolean(payload?.hasOptionsSheet && mode === "overwrite");
  if (!["add", "overwrite"].includes(mode)) {
    return json({ error: "Escolha adicionar produtos ou sobrescrever o estoque." }, 400);
  }
  if (!Array.isArray(records) || !records.length || records.length > 2000) {
    return json({ error: "A importação precisa conter até 2.000 produtos." }, 400);
  }
  if (optionSources.length > 12000) return json({ error: "A planilha contém opções demais para importar de uma só vez." }, 400);
  let importedOptions;
  try { importedOptions = optionSources.map(cleanOption); }
  catch (error) { return json({ error: error.message || "Há uma opção inválida na planilha." }, 400); }
  const requiredFields = ["marca", "produto", "linha", "fragrancia", "extra", "quantidade", "unidades"];
  const missingFields = requiredFields.filter((field) => records.some((source) => !Object.hasOwn(source || {}, field)));
  if (missingFields.length) {
    return json({ error: `A importação precisa incluir os campos: ${missingFields.join(", ")}.` }, 400);
  }
  const suppliedFields = new Set(Object.keys(records[0]));

  const dateRank = (value) => {
    const match = String(value || "").match(/^(\d{1,2})\/(\d{4})$/);
    return match ? Number(match[2]) * 12 + Number(match[1]) : null;
  };
  const chooseDate = (first, second, mode) => {
    const a = dateRank(first);
    const b = dateRank(second);
    if (a === null) return second || "";
    if (b === null) return first || "";
    return (mode === "earliest" ? a <= b : a >= b) ? first : second;
  };

  const grouped = new Map();
  try {
    for (const source of records) {
      const item = cleanItem(source);
      const groupedItem = grouped.get(item.match_key);
      if (groupedItem) {
        groupedItem.unidades += item.unidades;
        groupedItem.validade_min = chooseDate(groupedItem.validade_min, item.validade_min, "earliest");
        groupedItem.validade_max = chooseDate(groupedItem.validade_max, item.validade_max, "latest");
      } else {
        grouped.set(item.match_key, { ...item });
      }
    }
  } catch (error) {
    return json({ error: error.message || "A planilha contém um produto inválido." }, 400);
  }

  const importedUnits = [...grouped.values()].reduce((sum, item) => sum + Number(item.unidades || 0), 0);
  const session = env.DB.withSession("first-primary");
  const current = await session.prepare("SELECT * FROM catalog_items").all();
  const existingRows = current.results || [];
  const existingByMatchKey = new Map(existingRows.map((row) => [row.match_key, row]));
  const legacyByKey = new Map(existingRows
    .filter((row) => row.match_key === legacyMatchKey(row))
    .map((row) => [row.match_key, row]));
  const effectiveKeysById = new Map(existingRows.map((row) => [row.id, row.match_key]));
  const statements = [];
  if (replaceOptions) statements.push(env.DB.prepare("DELETE FROM catalog_options"));
  statements.push(...importedOptions.map((option) => optionUpsert(env, option, !payload?.hasOptionsSheet)));
  const updateSql = `UPDATE catalog_items SET
    match_key=?, marca=?, produto=?, apelido=?, linha=?, fragrancia=?, extra=?, categoria=?, quantidade=?,
    unidades=?, validade_min=?, validade_max=?, imagem_path=?, atualizado_em=CURRENT_TIMESTAMP
    WHERE id=?`;
  const insertSql = `INSERT INTO catalog_items
    (id, match_key, marca, produto, apelido, linha, fragrancia, extra, categoria, quantidade, unidades,
     validade_min, validade_max, imagem_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_key) DO UPDATE SET
      marca=excluded.marca, produto=excluded.produto, apelido=excluded.apelido, linha=excluded.linha,
      fragrancia=excluded.fragrancia, extra=excluded.extra, categoria=excluded.categoria,
      quantidade=excluded.quantidade, unidades=excluded.unidades,
      validade_min=excluded.validade_min, validade_max=excluded.validade_max,
      imagem_path=excluded.imagem_path, atualizado_em=CURRENT_TIMESTAMP`;

  for (const keyItem of grouped.values()) {
    let existing = existingByMatchKey.get(keyItem.match_key) || null;
    let metadataSource = existing;
    if (!existing) {
      const legacyKey = legacyMatchKey(keyItem);
      const legacy = legacyByKey.get(legacyKey) || null;
      if (legacy) {
        metadataSource = legacy;
        const legacyQuantity = normalize(legacy.quantidade);
        const incomingQuantity = normalize(keyItem.quantidade);
        if (!legacyQuantity || !incomingQuantity || legacyQuantity === incomingQuantity) {
          if (!incomingQuantity && legacyQuantity) keyItem.quantidade = legacy.quantidade;
          keyItem.match_key = matchKey(keyItem);
          existing = legacy;
          existingByMatchKey.set(keyItem.match_key, legacy);
          effectiveKeysById.set(legacy.id, keyItem.match_key);
        } else {
          const migratedKey = matchKey(legacy);
          if (migratedKey !== legacy.match_key) {
            statements.push(env.DB.prepare("UPDATE catalog_items SET match_key=? WHERE id=?").bind(migratedKey, legacy.id));
            existingByMatchKey.delete(legacy.match_key);
            existingByMatchKey.set(migratedKey, { ...legacy, match_key: migratedKey });
            effectiveKeysById.set(legacy.id, migratedKey);
          }
        }
        legacyByKey.delete(legacyKey);
      }
    }
    for (const field of ["apelido", "categoria", "imagem_path", "validade_min", "validade_max"]) {
      if (!suppliedFields.has(field)) keyItem[field] = metadataSource?.[field] || "";
    }
    keyItem.match_key = matchKey(keyItem);
    const values = dbValues(keyItem);
    let id;
    if (existing) {
      statements.push(env.DB.prepare(updateSql).bind(...values, existing.id));
      id = existing.id;
      effectiveKeysById.set(existing.id, keyItem.match_key);
    } else {
      id = crypto.randomUUID();
      statements.push(env.DB.prepare(insertSql).bind(id, ...values));
      effectiveKeysById.set(id, keyItem.match_key);
    }
    existingByMatchKey.set(keyItem.match_key, { ...(existing || {}), id, ...keyItem });
  }

  let deleted = 0;
  if (mode === "overwrite") {
    const importedKeys = new Set([...grouped.values()].map((item) => item.match_key));
    const staleRows = existingRows.filter((row) => !importedKeys.has(effectiveKeysById.get(row.id)));
    statements.push(...staleRows.map((row) => env.DB.prepare("DELETE FROM catalog_items WHERE id=?").bind(row.id)));
    deleted = staleRows.length;
  }

  statements.push(env.DB.prepare(`SELECT COUNT(*) AS products,
    COALESCE(SUM(unidades), 0) AS units,
    COALESCE(SUM(CASE WHEN unidades > 0 THEN 1 ELSE 0 END), 0) AS available_products
    FROM catalog_items`));
  const batch = await env.DB.batch(statements);
  const summary = batch[batch.length - 1]?.results?.[0];

  return json({
    mode,
    imported: records.length,
    products: grouped.size,
    importedUnits,
    databaseProducts: Number(summary?.products || 0),
    databaseUnits: Number(summary?.units || 0),
    availableProducts: Number(summary?.available_products || 0),
    deleted
  });
}

function slug(value) {
  return normalize(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "produto";
}

function base64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function uploadImage(request, env) {
  if (!env.GITHUB_TOKEN) {
    return json({ error: "Falta configurar o Secret GITHUB_TOKEN no Worker alternative para enviar imagens ao GitHub." }, 503);
  }
  if (!env.GITHUB_OWNER || !env.GITHUB_REPO) {
    return json({ error: "Faltam configurar GITHUB_OWNER e GITHUB_REPO nas variáveis do Worker alternative." }, 503);
  }
  const form = await request.formData();
  const optionUpload = String(form.get("kind") || "") === "produto";
  let record;
  if (optionUpload) {
    await ensureOptionsSchema(env);
    const brand = String(form.get("brand") || "").trim();
    const produto = String(form.get("value") || "").trim();
    record = await env.DB.prepare(`SELECT * FROM catalog_options WHERE kind='produto' AND scope_key=? AND value_key=?`)
      .bind(optionKey(brand), optionKey(produto)).first();
    if (!record) return json({ error: "Cadastre o Produto antes de associar a imagem." }, 404);
    record = { ...record, marca: brand, produto };
  } else {
    const id = String(form.get("id") || "");
    record = await findItem(env, id);
    if (!record) return json({ error: "Produto não encontrado." }, 404);
  }
  const file = form.get("image");
  if (!(file instanceof File)) return json({ error: "Selecione uma imagem." }, 400);
  const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  const extension = extensions[file.type];
  if (!extension) return json({ error: "Use uma imagem JPG, PNG ou WebP." }, 415);
  if (file.size > MAX_IMAGE_BYTES) return json({ error: "A imagem otimizada deve ter até 4 MB." }, 413);

  const path = `Imagens/uploads/${slug(record.marca)}-${slug(record.produto)}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const content = base64(bytes);
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetch(endpoint, {
    method: "PUT",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Rosany-Home-Beauty-Admin",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message: `Adiciona imagem para ${record.produto}`,
      branch: env.GITHUB_BRANCH || "main",
      content
    })
  });
  if (!response.ok) {
    console.error("GitHub image upload failed", response.status, await response.text());
    return json({ error: "Não foi possível salvar a imagem no repositório." }, 502);
  }

  const imagePath = `./${path}`;
  await ensureOptionsSchema(env);
  await env.DB.prepare(`UPDATE catalog_options SET imagem_path=?, updated_at=CURRENT_TIMESTAMP
    WHERE kind='produto' AND scope_key=? AND value_key=?`).bind(imagePath, optionKey(record.marca), optionKey(record.produto)).run();
  await env.DB.prepare(`UPDATE catalog_items SET imagem_path=?, atualizado_em=CURRENT_TIMESTAMP
    WHERE marca=? AND produto=?`).bind(imagePath, record.marca, record.produto).run();
  return json({ imagem_path: imagePath, deployPending: true });
}

async function adminRoute(request, env, url) {
  const identity = await requireAdmin(request, env);
  if (!identity) return json({ error: "Acesso administrativo não autorizado." }, 403);
  if (["POST", "PUT", "DELETE", "PATCH"].includes(request.method) && request.headers.get("Origin") !== url.origin) {
    return json({ error: "Solicitação de origem inválida." }, 403);
  }

  if (["/admin", "/admin/", "/admin/index.html"].includes(url.pathname)) {
    const assetUrl = new URL("/admin/index.html", url);
    const asset = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
    if (!asset.ok) return asset;
    const html = (await asset.text()).replaceAll("https://PREENCHER-PAGES-URL", env.PUBLIC_SITE_URL || "");
    return new Response(html, { status: asset.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (url.pathname.startsWith("/admin/")) return env.ASSETS.fetch(request);

  if (url.pathname === "/api/admin/options" && request.method === "GET") {
    return json(await listOptions(env));
  }
  if (url.pathname === "/api/admin/options" && request.method === "POST") {
    try {
      await ensureOptionsSchema(env);
      const option = cleanOption(await request.json());
      await optionUpsert(env, option).run();
      const saved = await env.DB.prepare(`SELECT * FROM catalog_options WHERE kind=? AND scope_key=? AND value_key=?`)
        .bind(option.kind, option.scope_key, option.value_key).first();
      if (option.kind === "produto") {
        await env.DB.prepare(`UPDATE catalog_items SET apelido=?, categoria=?, atualizado_em=CURRENT_TIMESTAMP
          WHERE marca=? AND produto=?`).bind(saved.alias, saved.category, saved.scope_label, saved.value).run();
      }
      return json(saved, 201);
    } catch (error) { return json({ error: error.message || "Não foi possível salvar a opção." }, error.status || 400); }
  }
  if (url.pathname === "/api/admin/options" && request.method === "PUT") {
    try { return json(await renameOption(env, await request.json())); }
    catch (error) { return json({ error: error.message || "Não foi possível editar a opção." }, error.status || 400); }
  }
  if (url.pathname === "/api/admin/options" && request.method === "DELETE") {
    try { return json(await deleteOption(env, await request.json())); }
    catch (error) { return json({ error: error.message || "Não foi possível excluir a opção." }, error.status || 400); }
  }
  if (url.pathname === "/api/admin/options/image" && request.method === "POST") return uploadImage(request, env);

  if (url.pathname === "/api/admin/items" && request.method === "GET") {
    await listOptions(env);
    const session = env.DB.withSession("first-primary");
    const rows = await session.prepare("SELECT * FROM catalog_items ORDER BY marca COLLATE NOCASE, produto COLLATE NOCASE, linha COLLATE NOCASE, fragrancia COLLATE NOCASE, quantidade COLLATE NOCASE").all();
    return json(await decorateItems(env, rows.results || []));
  }
  if (url.pathname === "/api/admin/items" && request.method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM catalog_items").run();
    return json({ deleted: Number(result.meta?.changes || 0) });
  }
  if (url.pathname === "/api/admin/items" && request.method === "POST") {
    try {
      const item = await saveItem(env, await request.json());
      return json(item, 201);
    } catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/admin/import" && request.method === "POST") {
    let payload;
    try { payload = await request.json(); }
    catch { return json({ error: "Não foi possível ler os dados da planilha enviados." }, 400); }
    try { return await saveImport(env, payload); }
    catch (error) {
      console.error("Falha ao importar estoque em lote.", error);
      return json({ error: "A importação não foi confirmada. Recarregue o estoque e confira os dados antes de tentar novamente." }, 500);
    }
  }
  if (url.pathname === "/api/admin/image" && request.method === "POST") return uploadImage(request, env);

  const match = url.pathname.match(/^\/api\/admin\/items\/([^/]+)$/);
  if (match && request.method === "PUT") {
    try {
      const item = await saveItem(env, await request.json(), decodeURIComponent(match[1]));
      return item ? json(item) : json({ error: "Produto não encontrado." }, 404);
    } catch (error) { return json({ error: error.message }, 400); }
  }
  if (match && request.method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM catalog_items WHERE id=?").bind(decodeURIComponent(match[1])).run();
    return result.meta.changes ? json({ deleted: true }) : json({ error: "Produto não encontrado." }, 404);
  }
  return json({ error: "Rota administrativa não encontrada." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return Response.redirect(new URL("/admin", url), 302);
    if (url.pathname.startsWith("/admin") || url.pathname.startsWith(PRIVATE_PREFIX)) {
      return adminRoute(request, env, url);
    }
    return json({ error: "Not found" }, 404);
  }
};
