const { getConfig, sendJson, supabaseRequest } = require("../../lib/admin");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const config = getConfig();
    const response = await supabaseRequest(config, "store_config?select=hero_slides,footer_gallery_images&id=eq.true&limit=1");
    if (!response.ok) {
      console.error("Public storefront content request failed.", response.status);
      return sendJson(res, 503, { error: "Storefront content is temporarily unavailable." });
    }
    const rows = await response.json();
    if (!rows[0]) {
      return sendJson(res, 503, { error: "Storefront content has not been configured." });
    }
    return sendJson(res, 200, {
      hero_slides: (rows[0].hero_slides || []).filter((slide) => slide.active !== false),
      footer_images: (rows[0].footer_gallery_images || []).filter((photo) => photo.active !== false)
    });
  } catch (error) {
    console.error("Public storefront content is unavailable.", error);
    return sendJson(res, 503, { error: "Storefront content is temporarily unavailable." });
  }
};
