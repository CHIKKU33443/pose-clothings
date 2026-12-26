const { getConfig, sendJson, supabaseRequest } = require("../../lib/admin");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const config = getConfig();
    const response = await supabaseRequest(config, "store_settings?select=value&key=eq.shipping&limit=1");
    if (!response.ok) {
      console.error("Public store settings request failed.", response.status);
      return sendJson(res, 503, { error: "Store settings are temporarily unavailable." });
    }
    const rows = await response.json();
    const settings = rows[0] && rows[0].value;
    if (!settings) return sendJson(res, 503, { error: "Store settings have not been configured." });
    return sendJson(res, 200, {
      free_shipping_threshold: Number(settings.free_shipping_threshold ?? 999),
      low_stock_threshold: Number(settings.low_stock_threshold ?? 3),
      whatsapp_number: settings.whatsapp_number || "917025319976",
      kerala_fee: Number(settings.kerala_fee),
      rest_of_india_fee: Number(settings.rest_of_india_fee),
      dispatch_window: settings.dispatch_window,
      kerala_delivery_window: settings.kerala_delivery_window,
      rest_of_india_delivery_window: settings.rest_of_india_delivery_window,
      carrier: settings.carrier
    });
  } catch (error) {
    console.error("Public store settings are unavailable.", error);
    return sendJson(res, 503, { error: "Store settings are temporarily unavailable." });
  }
};
