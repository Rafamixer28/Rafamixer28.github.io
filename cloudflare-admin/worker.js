import { createRemoteJWKSet, jwtVerify } from "jose";

const FIELDS = [
  "marca", "produto", "linha", "fragrancia", "extra", "categoria",
  "quantidade", "unidades", "validade_min", "validade_max", "imagem_path"
];
const INVENTORY_FIELDS = new Set(["unidades", "validade_min", "validade_max"]);
const PRIVATE_PREFIX = "/api/admin/";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
let accessJwks;
let accessJwksUrl = "";

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function normalize(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function matchKey(item) {
  return JSON.stringify([item.marca, item.produto, item.linha, item.fragrancia, item.extra, item.quantidade].map(normalize));
}

function legacyMatchKey(item) {
  return JSON.stringify([item.marca, item.produto, item.linha, item.fragrancia, item.extra].map(normalize));
}

function cleanItem(source, previous = {}) {
  const item = {};
  for (const field of FIELDS) item[field] = String(source?.[field] ?? previous[field] ?? "").trim();
  const unitsText = item.unidades.replace(",", ".");
  const units = unitsText === "" ? 0 : Number(unitsText);
  if (!Number.isFinite(units) || units < 0) throw new Error("Informe um número de unidades igual ou maior que zero.");
  item.unidades = units;
  item.validade_min = validDate(item.validade_min);
  item.validade_max = validDate(item.validade_max);
  item.match_key = matchKey(item);
  if (!item.marca || !item.produto || !item.linha) {
    throw new Error("Marca, Produto e Linha são campos obrigatórios.");
  }
  return item;
}

function validDate(value) {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  const match = normalized.match(/^(\d{1,2})\/(\d{4})$/);
  if (!match) throw new Error("Validade deve usar o formato MM/AAAA.");
  const month = Number(match[1]);
  if (month < 1 || month > 12) throw new Error("O mês de validade deve ficar entre 01 e 12.");
  return `${String(month).padStart(2, "0")}/${match[2]}`;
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
  return [item.match_key, item.marca, item.produto, item.linha, item.fragrancia, item.extra,
    item.categoria, item.quantidade, item.unidades, item.validade_min, item.validade_max, item.imagem_path];
}

async function saveItem(env, source, id = "") {
  const previous = id ? await findItem(env, id) : null;
  if (id && !previous) return null;
  const item = cleanItem(source, previous || {});
  const values = dbValues(item);
  if (previous) {
    await env.DB.prepare(`UPDATE catalog_items SET
      match_key=?, marca=?, produto=?, linha=?, fragrancia=?, extra=?, categoria=?, quantidade=?,
      unidades=?, validade_min=?, validade_max=?, imagem_path=?, atualizado_em=CURRENT_TIMESTAMP
      WHERE id=?`).bind(...values, id).run();
    return { id, ...item };
  }
  const newId = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO catalog_items
    (id, match_key, marca, produto, linha, fragrancia, extra, categoria, quantidade, unidades,
     validade_min, validade_max, imagem_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_key) DO UPDATE SET
      marca=excluded.marca, produto=excluded.produto, linha=excluded.linha,
      fragrancia=excluded.fragrancia, extra=excluded.extra, categoria=excluded.categoria,
      quantidade=excluded.quantidade, unidades=excluded.unidades,
      validade_min=excluded.validade_min, validade_max=excluded.validade_max,
      imagem_path=excluded.imagem_path, atualizado_em=CURRENT_TIMESTAMP`)
    .bind(newId, ...values).run();
  const saved = await env.DB.prepare("SELECT * FROM catalog_items WHERE match_key=?").bind(item.match_key).first();
  return saved;
}

async function saveImport(env, payload) {
  const mode = Array.isArray(payload) ? "add" : String(payload?.mode || "");
  const records = Array.isArray(payload) ? payload : payload?.records;
  if (!["add", "overwrite"].includes(mode)) {
    return json({ error: "Escolha adicionar produtos ou sobrescrever o estoque." }, 400);
  }
  if (!Array.isArray(records) || !records.length || records.length > 2000) {
    return json({ error: "A importação precisa conter até 2.000 produtos." }, 400);
  }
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

  for (const keyItem of grouped.values()) {
    let existing = await env.DB.prepare("SELECT * FROM catalog_items WHERE match_key=?").bind(keyItem.match_key).first();
    let metadataSource = existing;
    if (!existing) {
      const legacyKey = legacyMatchKey(keyItem);
      const legacy = await env.DB.prepare("SELECT * FROM catalog_items WHERE match_key=?").bind(legacyKey).first();
      if (legacy) {
        metadataSource = legacy;
        const legacyQuantity = normalize(legacy.quantidade);
        const incomingQuantity = normalize(keyItem.quantidade);
        if (!legacyQuantity || !incomingQuantity || legacyQuantity === incomingQuantity) {
          if (!incomingQuantity && legacyQuantity) keyItem.quantidade = legacy.quantidade;
          keyItem.match_key = matchKey(keyItem);
          await env.DB.prepare("UPDATE catalog_items SET match_key=? WHERE id=?").bind(keyItem.match_key, legacy.id).run();
          existing = { ...legacy, match_key: keyItem.match_key };
        } else {
          const migratedKey = matchKey(legacy);
          await env.DB.prepare("UPDATE catalog_items SET match_key=? WHERE id=?").bind(migratedKey, legacy.id).run();
        }
      }
    }
    for (const field of ["categoria", "imagem_path", "validade_min", "validade_max"]) {
      if (!suppliedFields.has(field)) keyItem[field] = metadataSource?.[field] || "";
    }
    await saveItem(env, keyItem, existing?.id || "");
  }

  const importedUnits = [...grouped.values()].reduce((sum, item) => sum + Number(item.unidades || 0), 0);
  let deleted = 0;
  if (mode === "overwrite") {
    const importedKeys = new Set([...grouped.values()].map((item) => item.match_key));
    const existingRows = await env.DB.prepare("SELECT id, match_key FROM catalog_items").all();
    const staleRows = (existingRows.results || []).filter((row) => !importedKeys.has(row.match_key));
    for (let offset = 0; offset < staleRows.length; offset += 100) {
      const statements = staleRows.slice(offset, offset + 100).map((row) =>
        env.DB.prepare("DELETE FROM catalog_items WHERE id=?").bind(row.id)
      );
      await env.DB.batch(statements);
    }
    deleted = staleRows.length;
  }

  const session = env.DB.withSession("first-primary");
  const summary = await session.prepare(`SELECT COUNT(*) AS products,
    COALESCE(SUM(unidades), 0) AS units,
    COALESCE(SUM(CASE WHEN unidades > 0 THEN 1 ELSE 0 END), 0) AS available_products
    FROM catalog_items`).first();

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
  if (!env.GITHUB_TOKEN) return json({ error: "A conexão segura com o repositório ainda não foi configurada." }, 503);
  const form = await request.formData();
  const id = String(form.get("id") || "");
  const record = await findItem(env, id);
  if (!record) return json({ error: "Produto não encontrado." }, 404);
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

  if (url.pathname === "/api/admin/items" && request.method === "GET") {
    const session = env.DB.withSession("first-primary");
    const rows = await session.prepare("SELECT * FROM catalog_items ORDER BY marca COLLATE NOCASE, produto COLLATE NOCASE, linha COLLATE NOCASE, fragrancia COLLATE NOCASE, quantidade COLLATE NOCASE").all();
    return json(rows.results || []);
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
    try { return await saveImport(env, await request.json()); }
    catch (error) { return json({ error: error.message || "Não foi possível importar os produtos." }, 400); }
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
