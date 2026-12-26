const { getConfig, sendJson, requireSameOrigin, requireAdmin, readJsonBody, supabaseRequest } = require("../../../../lib/admin");
const { UUID, PRODUCT_SIZES } = require("../../../../lib/admin-products");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (req.method !== "PATCH") {
    res.setHeader("Allow", "PATCH");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;
  const id = typeof req.query.id === "string" ? req.query.id : "";
  if (!UUID.test(id)) return sendJson(res, 400, { error: "A valid product ID is required." });
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter valid inventory JSON data." });
  }
  if (Array.isArray(body.updates)) {
    if (!body.updates.length || body.updates.length > 20 || body.updates.some((item) =>
      !item || typeof item !== "object" || !PRODUCT_SIZES.has(String(item.size || "").trim().toUpperCase()) ||
      typeof item.stock_qty === "boolean" ||
      (typeof item.stock_qty === "string" && !item.stock_qty.trim()) ||
      !Number.isInteger(Number(item.stock_qty)) || Number(item.stock_qty) < 0 || Number(item.stock_qty) > 100000 ||
      (item.sku !== undefined && String(item.sku).length > 64)
    )) {
      return sendJson(res, 400, { error: "Check each size and non-negative whole-number stock value." });
    }
    const sizes = body.updates.map((item) => String(item.size).trim().toUpperCase());
    if (new Set(sizes).size !== sizes.length) return sendJson(res, 400, { error: "A size can only appear once in a Save All request." });
    let batchConfig;
    try {
      batchConfig = getConfig();
    } catch (error) {
      console.error(error.message);
      return sendJson(res, 503, { error: "Admin backend is not configured yet." });
    }
    if (!await requireAdmin(req, res, batchConfig)) return;
    try {
      const response = await supabaseRequest(batchConfig, "rpc/adjust_variant_stock_batch", {
        method: "POST",
        body: {
          p_product_id: id,
          p_updates: body.updates.map((item) => ({
            size: String(item.size).trim().toUpperCase(),
            stock_qty: Number(item.stock_qty),
            sku: typeof item.sku === "string" ? item.sku.trim() : ""
          }))
        }
      });
      if (!response.ok) {
        console.error("Admin bulk stock update failed.", response.status, (await response.text()).slice(0, 500));
        return sendJson(res, 409, { error: "Inventory could not be saved. Refresh stock values and try again." });
      }
      return sendJson(res, 200, await response.json());
    } catch (error) {
      console.error("Admin bulk stock request failed.", error);
      return sendJson(res, 503, { error: "Inventory is temporarily unavailable." });
    }
  }
  const size = typeof body.size === "string" ? body.size.trim().toUpperCase() : "";
  const hasDelta = body.delta !== undefined;
  const hasExact = body.stock_qty !== undefined;
  const quantity = hasExact ? Number(body.stock_qty) : null;
  if (!PRODUCT_SIZES.has(size) || hasDelta === hasExact ||
      (hasDelta && ![-1, 1].includes(body.delta)) ||
      (hasExact && (typeof body.stock_qty === "boolean" ||
        (typeof body.stock_qty === "string" && !body.stock_qty.trim()) ||
        !Number.isInteger(quantity) || quantity < 0 || quantity > 100000))) {
    return sendJson(res, 400, { error: "Choose a valid size and provide either a +1/-1 change or an exact stock quantity." });
  }
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  if (!await requireAdmin(req, res, config)) return;
  try {
    const response = await supabaseRequest(config, "rpc/adjust_variant_stock", {
      method: "POST",
      body: {
        p_product_id: id,
        p_size: size,
        p_sku: typeof body.sku === "string" ? body.sku.trim() : null,
        p_delta: hasDelta ? body.delta : null,
        p_stock_qty: hasExact ? quantity : null,
        p_reason: typeof body.reason === "string" ? body.reason.trim().slice(0, 160) : "Manual stock adjustment"
      }
    });
    if (!response.ok) {
      console.error("Admin stock adjustment failed.", response.status, (await response.text()).slice(0, 500));
      return sendJson(res, 409, { error: "Stock could not be updated. Refresh inventory and try again." });
    }
    const rows = await response.json();
    return sendJson(res, 200, Array.isArray(rows) ? rows[0] : rows);
  } catch (error) {
    console.error("Admin stock request failed.", error);
    return sendJson(res, 503, { error: "Stock is temporarily unavailable for editing." });
  }
};
