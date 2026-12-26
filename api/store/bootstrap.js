const { getConfig, sendJson, supabaseRequest } = require("../../lib/admin");
const { loadCatalog } = require("../../lib/catalog");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const config = getConfig();
    const [catalog, configResponse, categoryResponse, shippingResponse] = await Promise.all([
      loadCatalog(config),
      supabaseRequest(config, "store_config?select=*&id=eq.true&limit=1"),
      supabaseRequest(config, "categories?select=id,name,slug,image_url,sort_order,is_active&is_active=eq.true&order=sort_order.asc"),
      supabaseRequest(config, "store_settings?select=value&key=eq.shipping&limit=1")
    ]);
    if (!configResponse.ok || !categoryResponse.ok || !shippingResponse.ok) {
      console.error("Storefront bootstrap data request failed.", configResponse.status, categoryResponse.status, shippingResponse.status);
      return sendJson(res, 503, { error: "Storefront configuration is temporarily unavailable." });
    }

    const configRows = await configResponse.json();
    const categories = await categoryResponse.json();
    const shippingRows = await shippingResponse.json();
    if (!configRows[0]) return sendJson(res, 503, { error: "Storefront configuration has not been initialized." });
    return sendJson(res, 200, {
      config: configRows[0],
      categories,
      products: catalog.products,
      managedLegacyIds: catalog.managedLegacyIds,
      shipping: shippingRows[0] ? shippingRows[0].value : {}
    });
  } catch (error) {
    console.error("Storefront bootstrap is unavailable.", error);
    return sendJson(res, 503, { error: "The storefront could not be initialized." });
  }
};
