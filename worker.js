async function getPublicCatalog(env) {
  try {
    const result = await env.DB.prepare(`
      SELECT marca, produto, linha, fragrancia, extra, categoria, quantidade, imagem_path
      FROM catalog_items
      WHERE CAST(unidades AS REAL) > 0
      ORDER BY marca COLLATE NOCASE, produto COLLATE NOCASE, linha COLLATE NOCASE,
        fragrancia COLLATE NOCASE
    `).all();

    const products = (result.results || []).map((item) => ({
      marca: item.marca,
      produto: item.produto,
      linha: item.linha,
      fragrancia: item.fragrancia,
      extra: item.extra,
      categoria: item.categoria,
      quantidade: item.quantidade,
      imagem: item.imagem_path
    }));

    return Response.json(products, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Falha ao carregar o catálogo público", error);
    return Response.json({ error: "catalog_unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" }
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/catalog") {
      if (request.method !== "GET") {
        return new Response("Method not allowed", {
          status: 405,
          headers: { Allow: "GET", "Cache-Control": "no-store" }
        });
      }
      return getPublicCatalog(env);
    }

    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "not_found" }, {
        status: 404,
        headers: { "Cache-Control": "no-store" }
      });
    }

    return env.ASSETS.fetch(request);
  }
};
