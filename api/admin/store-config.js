const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");

function validImage(value) {
  return typeof value === "string" && value.length <= 1000 &&
    (/^assets\/[A-Za-z0-9._/-]+$/.test(value) && !value.split("/").includes("..") ||
      /^https:\/\/[^\s"'<>]+$/i.test(value));
}

function validate(body, current) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const next = { ...current };
  const textFields = ["top_announcement_text", "bottom_announcement_text"];
  for (const key of textFields) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== "string" || body[key].trim().length > 400) return null;
      next[key] = body[key].trim();
    }
  }
  const booleanFields = ["top_announcement_active", "bottom_announcement_active"];
  for (const key of booleanFields) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== "boolean") return null;
      next[key] = body[key];
    }
  }
  for (const key of ["top_announcement_speed", "bottom_announcement_speed", "low_stock_threshold"]) {
    if (body[key] !== undefined) {
      const value = Number(body[key]);
      const min = key === "low_stock_threshold" ? 0 : 5;
      const max = key === "low_stock_threshold" ? 100000 : 240;
      if (typeof body[key] === "boolean" || !Number.isInteger(value) || value < min || value > max) return null;
      next[key] = value;
    }
  }
  for (const key of ["free_shipping_threshold", "flat_shipping_fee"]) {
    if (body[key] !== undefined) {
      const value = Number(body[key]);
      if (typeof body[key] === "boolean" || !Number.isFinite(value) || value < 0 || value > 10000000) return null;
      next[key] = value;
    }
  }
  if (body.whatsapp_number !== undefined) {
    if (typeof body.whatsapp_number !== "string" || !/^\d{8,15}$/.test(body.whatsapp_number)) return null;
    next.whatsapp_number = body.whatsapp_number;
  }
  if (body.whatsapp_group_url !== undefined) {
    if (typeof body.whatsapp_group_url !== "string" || body.whatsapp_group_url.length > 500 ||
        (body.whatsapp_group_url && !/^https:\/\/[^\s"'<>]+$/i.test(body.whatsapp_group_url))) return null;
    next.whatsapp_group_url = body.whatsapp_group_url;
  }
  if (body.hero_slides !== undefined) {
    if (!Array.isArray(body.hero_slides) || body.hero_slides.length !== 4) return null;
    next.hero_slides = body.hero_slides.map((slide, index) => {
      if (!slide || typeof slide !== "object" || Array.isArray(slide) ||
          !validImage(slide.desktop_image) || !validImage(slide.mobile_image) ||
          !["all-products", "new-collection"].includes(slide.link_target) ||
          typeof slide.cta_label !== "string" || !slide.cta_label.trim() || slide.cta_label.length > 32 ||
          typeof (slide.size_guide || "") !== "string" || (slide.size_guide || "").length > 500 ||
          typeof (slide.quality_guide || "") !== "string" || (slide.quality_guide || "").length > 500 ||
          (slide.active !== undefined && typeof slide.active !== "boolean")) return null;
      return {
        desktop_image: slide.desktop_image,
        mobile_image: slide.mobile_image,
        link_target: slide.link_target,
        cta_label: slide.cta_label.trim(),
        size_guide: slide.size_guide || "",
        quality_guide: slide.quality_guide || "",
        sort_order: index,
        active: slide.active !== false
      };
    });
    if (next.hero_slides.includes(null)) return null;
  }
  if (body.footer_gallery_images !== undefined) {
    if (!Array.isArray(body.footer_gallery_images) || body.footer_gallery_images.length !== 5) return null;
    next.footer_gallery_images = body.footer_gallery_images.map((image, index) => {
      if (!image || typeof image !== "object" || Array.isArray(image) ||
          !validImage(image.image_url) || typeof image.alt_text !== "string" ||
          !image.alt_text.trim() || image.alt_text.length > 120 ||
          (image.active !== undefined && typeof image.active !== "boolean")) return null;
      return {
        image_url: image.image_url,
        alt_text: image.alt_text.trim(),
        sort_order: index,
        active: image.active !== false
      };
    });
    if (next.footer_gallery_images.includes(null)) return null;
  }
  return next;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (!["GET", "PUT", "PATCH"].includes(req.method)) {
    res.setHeader("Allow", "GET, PUT, PATCH");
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
    const response = await supabaseRequest(config, "store_config?select=*&id=eq.true&limit=1");
    if (!response.ok) return sendJson(res, 502, { error: "Store configuration could not be loaded." });
    const rows = await response.json();
    return rows[0]
      ? sendJson(res, 200, rows[0])
      : sendJson(res, 503, { error: "Store configuration has not been initialized." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: "Enter valid store configuration data." });
  }
  const currentResponse = await supabaseRequest(config, "store_config?select=*&id=eq.true&limit=1");
  if (!currentResponse.ok) return sendJson(res, 502, { error: "Current store configuration could not be loaded." });
  const currentRows = await currentResponse.json();
  if (!currentRows[0]) return sendJson(res, 503, { error: "Store configuration has not been initialized." });
  const next = validate(body, currentRows[0]);
  if (!next) return sendJson(res, 400, { error: "Check announcement text, image slots, shipping values, and WhatsApp settings." });

  const response = await supabaseRequest(config, "store_config?id=eq.true", {
    method: "PATCH",
    body: next,
    prefer: "return=representation"
  });
  if (!response.ok) {
    console.error("Admin store configuration update failed.", response.status);
    return sendJson(res, 502, { error: "Store configuration could not be saved." });
  }
  const rows = await response.json();
  if (!rows[0]) return sendJson(res, 404, { error: "Store configuration not found." });
  const shippingResponse = await supabaseRequest(config, "store_settings?select=value&key=eq.shipping&limit=1");
  if (!shippingResponse.ok) return sendJson(res, 502, { error: "Shipping configuration could not be synchronized." });
  const shippingRows = await shippingResponse.json();
  const shipping = {
    ...(shippingRows[0] ? shippingRows[0].value : {}),
    kerala_fee: rows[0].flat_shipping_fee,
    rest_of_india_fee: rows[0].flat_shipping_fee,
    free_shipping_threshold: rows[0].free_shipping_threshold,
    low_stock_threshold: rows[0].low_stock_threshold,
    whatsapp_number: rows[0].whatsapp_number
  };
  const synced = await supabaseRequest(config, "store_settings?on_conflict=key", {
    method: "POST",
    body: { key: "shipping", value: shipping },
    prefer: "resolution=merge-duplicates,return=minimal"
  });
  if (!synced.ok) {
    console.error("Store config was saved but shipping settings could not be synchronized.", synced.status);
    return sendJson(res, 502, { error: "Store configuration was saved, but shipping settings could not be synchronized." });
  }
  return sendJson(res, 200, rows[0]);
};
