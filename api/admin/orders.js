const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");
const { UUID } = require("../../lib/admin-products");

const ORDER_STATUSES = new Set(["pending", "confirmed", "packed", "shipped", "delivered", "cancelled"]);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (!["GET", "PATCH"].includes(req.method)) {
    res.setHeader("Allow", "GET, PATCH");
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

  if (req.method === "GET") {
    const response = await supabaseRequest(config, "orders?select=*&order=created_at.desc&limit=200");
    if (!response.ok) {
      console.error("Admin orders request failed.", response.status);
      return sendJson(res, 502, { error: "Orders could not be loaded." });
    }
    return sendJson(res, 200, await response.json());
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter valid order JSON data." });
  }
  if (!UUID.test(body.id || "")) return sendJson(res, 400, { error: "A valid order ID is required." });
  if (body.status !== undefined) {
    if (!ORDER_STATUSES.has(body.status)) return sendJson(res, 400, { error: "Choose a valid order status." });
    const statusResponse = await supabaseRequest(config, "rpc/set_order_status", {
      method: "POST",
      body: { p_order_id: body.id, p_status: body.status }
    });
    if (!statusResponse.ok) {
      console.error("Admin order status update failed.", statusResponse.status, (await statusResponse.text()).slice(0, 500));
      return sendJson(res, 409, { error: "That order status change was rejected. Refresh and check current stock/status." });
    }
    const rows = await statusResponse.json();
    if (!Array.isArray(rows) || !rows[0]) return sendJson(res, 502, { error: "The updated order was not returned." });
    if (body.tracking_number === undefined) return sendJson(res, 200, rows[0]);
  }

  if (body.tracking_number !== undefined) {
    if (typeof body.tracking_number !== "string" || body.tracking_number.trim().length > 100) {
      return sendJson(res, 400, { error: "Tracking ID must be 100 characters or fewer." });
    }
    const lookup = await supabaseRequest(config, `orders?select=status&id=eq.${encodeURIComponent(body.id)}&limit=1`);
    if (!lookup.ok) return sendJson(res, 502, { error: "Order status could not be checked." });
    const currentRows = await lookup.json();
    if (!currentRows[0]) return sendJson(res, 404, { error: "Order not found." });
    const allowedStatus = body.status || currentRows[0].status;
    if (!["shipped", "delivered"].includes(allowedStatus)) {
      return sendJson(res, 400, { error: "Save a tracking ID after the order is marked shipped." });
    }
    const update = await supabaseRequest(config, `orders?id=eq.${encodeURIComponent(body.id)}`, {
      method: "PATCH",
      body: { tracking_number: body.tracking_number.trim() || null },
      prefer: "return=representation"
    });
    if (!update.ok) return sendJson(res, 502, { error: "Tracking ID could not be saved." });
    const updatedRows = await update.json();
    return sendJson(res, 200, updatedRows[0]);
  }
  return sendJson(res, 400, { error: "No order update was provided." });
};
