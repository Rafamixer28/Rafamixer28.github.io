export async function onRequestGet({ env }) {
  try {
    const result = await env.DB.prepare(`
      SELECT marca, produto, linha, fragrancia, extra, categoria, imagem_path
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
      imagem: item.imagem_path
    }));

    return Response.json(products, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Falha ao carregar o catálogo público", error);
    return Response.json({ error: "catalog_unavailable" }, { status: 503 });
  }
}
