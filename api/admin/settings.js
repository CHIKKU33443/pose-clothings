const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");

function validNumber(value, min, max) {
  if (typeof value === "boolean" || (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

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
    const response = await supabaseRequest(config, "store_settings?select=key,value&key=eq.shipping&limit=1");
    if (!response.ok) return sendJson(res, 502, { error: "Store settings could not be loaded." });
    const rows = await response.json();
    return sendJson(res, 200, rows[0] ? rows[0].value : {});
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter valid settings JSON data." });
  }
  const currentResponse = await supabaseRequest(config, "store_settings?select=value&key=eq.shipping&limit=1");
  if (!currentResponse.ok) return sendJson(res, 502, { error: "Current settings could not be loaded." });
  const rows = await currentResponse.json();
  const current = rows[0] && rows[0].value || {};
  const supplied = body.value && typeof body.value === "object" && !Array.isArray(body.value) ? body.value : body;
  const settingNumber = (key, min, max, fallback) =>
    supplied[key] === undefined ? validNumber(fallback, min, max) : validNumber(supplied[key], min, max);
  const next = {
    ...current,
    kerala_fee: settingNumber("kerala_fee", 0, 100000, current.kerala_fee),
    rest_of_india_fee: settingNumber("rest_of_india_fee", 0, 100000, current.rest_of_india_fee),
    free_shipping_threshold: settingNumber("free_shipping_threshold", 0, 10000000, current.free_shipping_threshold ?? 999),
    low_stock_threshold: settingNumber("low_stock_threshold", 0, 100000, current.low_stock_threshold ?? 3),
    dispatch_window: typeof supplied.dispatch_window === "string" ? supplied.dispatch_window.trim().slice(0, 80) : current.dispatch_window,
    kerala_delivery_window: typeof supplied.kerala_delivery_window === "string" ? supplied.kerala_delivery_window.trim().slice(0, 80) : current.kerala_delivery_window,
    rest_of_india_delivery_window: typeof supplied.rest_of_india_delivery_window === "string" ? supplied.rest_of_india_delivery_window.trim().slice(0, 80) : current.rest_of_india_delivery_window,
    carrier: typeof supplied.carrier === "string" ? supplied.carrier.trim().slice(0, 80) : current.carrier,
    whatsapp_number: typeof supplied.whatsapp_number === "string" ? supplied.whatsapp_number.replace(/\D/g, "").slice(0, 15) : current.whatsapp_number
  };
  if (Object.values(next).some((value) => value === null) ||
      !Number.isInteger(next.low_stock_threshold) ||
      !next.dispatch_window || !next.kerala_delivery_window || !next.rest_of_india_delivery_window ||
      !next.carrier || !/^\d{8,15}$/.test(next.whatsapp_number || "")) {
    return sendJson(res, 400, { error: "Check fees, free-shipping and low-stock thresholds, delivery text, and WhatsApp number." });
  }
  const response = await supabaseRequest(config, "store_settings?on_conflict=key", {
    method: "POST",
    body: { key: "shipping", value: next },
    prefer: "resolution=merge-duplicates,return=representation"
  });
  if (!response.ok) {
    console.error("Admin store settings update failed.", response.status);
    return sendJson(res, 502, { error: "Store settings could not be saved." });
  }
  const saved = await response.json();
  const configSync = await supabaseRequest(config, "store_config?id=eq.true", {
    method: "PATCH",
    body: {
      free_shipping_threshold: next.free_shipping_threshold,
      flat_shipping_fee: next.kerala_fee,
      low_stock_threshold: next.low_stock_threshold,
      whatsapp_number: next.whatsapp_number
    },
    prefer: "return=minimal"
  });
  if (!configSync.ok) {
    console.error("Shipping settings were saved but store config could not be synchronized.", configSync.status);
    return sendJson(res, 502, { error: "Shipping settings were saved, but storefront configuration could not be synchronized." });
  }
  return sendJson(res, 200, saved[0] ? saved[0].value : next);
};
