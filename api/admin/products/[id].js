const { getConfig, sendJson, requireSameOrigin, requireAdmin, readJsonBody, supabaseRequest } = require("../../../lib/admin");
const { UUID, saveProduct } = require("../../../lib/admin-products");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (!["PATCH", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "PATCH, DELETE");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;
  const id = typeof req.query.id === "string" ? req.query.id : "";
  if (!UUID.test(id)) return sendJson(res, 400, { error: "A valid product ID is required." });
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  if (!await requireAdmin(req, res, config)) return;
  try {
    if (req.method === "DELETE") {
      const response = await supabaseRequest(config, `products?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { is_active: false, active: false },
        prefer: "return=representation"
      });
      if (!response.ok) return sendJson(res, 502, { error: "Product could not be archived." });
      const rows = await response.json();
      if (!rows[0]) return sendJson(res, 404, { error: "Product not found." });
      return sendJson(res, 200, rows[0]);
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return sendJson(res, 400, { error: "Enter valid product JSON data." });
    }
    if (Object.keys(body).length === 1 && typeof body.is_active === "boolean") {
      const response = await supabaseRequest(config, `products?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { is_active: body.is_active, active: body.is_active },
        prefer: "return=representation"
      });
      if (!response.ok) return sendJson(res, 502, { error: "Product visibility could not be updated." });
      const rows = await response.json();
      if (!rows[0]) return sendJson(res, 404, { error: "Product not found." });
      return sendJson(res, 200, rows[0]);
    }
    const result = await saveProduct(config, body, id);
    return sendJson(res, result.status, result.error ? { error: result.error } : result.product);
  } catch (error) {
    console.error("Admin product update failed.", error);
    return sendJson(res, 503, { error: "The product could not be updated." });
  }
};
