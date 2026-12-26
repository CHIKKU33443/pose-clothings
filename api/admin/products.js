const { getConfig, sendJson, requireSameOrigin, requireAdmin, readJsonBody, supabaseRequest } = require("../../lib/admin");
const { getAdminProducts, saveProduct } = require("../../lib/admin-products");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (req.method !== "GET" && !requireSameOrigin(req, res)) return;
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  if (!await requireAdmin(req, res, config)) return;
  try {
    if (req.method === "GET") return sendJson(res, 200, await getAdminProducts(config));
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return sendJson(res, 400, { error: "Enter valid product JSON data." });
    }
    if (req.method === "PATCH" || req.method === "DELETE") {
      const id = typeof body.id === "string"
        ? body.id
        : typeof req.query?.id === "string" ? req.query.id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return sendJson(res, 400, { error: "A valid product ID is required." });
      }
      const patchFields = { ...body };
      delete patchFields.id;
      if (req.method === "DELETE" || (Object.keys(patchFields).length === 1 && typeof patchFields.is_active === "boolean")) {
        const isActive = req.method !== "DELETE" && patchFields.is_active;
        const response = await supabaseRequest(config, `products?id=eq.${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: { is_active: isActive, active: isActive },
          prefer: "return=representation"
        });
        if (!response.ok) return sendJson(res, 502, { error: "Product could not be archived." });
        const rows = await response.json();
        return rows[0] ? sendJson(res, 200, rows[0]) : sendJson(res, 404, { error: "Product not found." });
      }
      const { id: productId, ...product } = body;
      const result = await saveProduct(config, product, id);
      return sendJson(res, result.status, result.error ? { error: result.error } : result.product);
    }
    const result = await saveProduct(config, body, null);
    return sendJson(res, result.status, result.error ? { error: result.error } : result.product);
  } catch (error) {
    console.error("Admin product request failed.", error);
    return sendJson(res, 503, { error: "The product request is temporarily unavailable." });
  }
};
