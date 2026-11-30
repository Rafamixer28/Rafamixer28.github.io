export async function onRequestGet({ env, params, request }) {
  const item = await env.DB.prepare(`
    SELECT imagem_path
    FROM catalog_items
    WHERE id = ? AND CAST(unidades AS REAL) > 0
  `).bind(String(params.id)).first();

  if (!item?.imagem_path) return new Response("Not found", { status: 404 });

  const target = String(item.imagem_path);
  if (!target.startsWith("./Imagens/") && !target.startsWith("/Imagens/")) {
    return new Response("Not found", { status: 404 });
  }

  const location = new URL(target.replace(/^\.\//, "/"), request.url);
  return new Response(null, {
    status: 302,
    headers: { Location: location.href, "Cache-Control": "no-store" }
  });
}
