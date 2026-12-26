const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");

const DESTINATIONS = new Set(["all-products", "new-collection"]);
const ASSET_PATH = /^assets\/[A-Za-z0-9._/-]{1,300}$/;
const REMOTE_IMAGE = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[^\s"'<>]*)?$/i;

function validImage(value) {
  return typeof value === "string" && value.length <= 500 &&
    (ASSET_PATH.test(value) || REMOTE_IMAGE.test(value)) &&
    !value.split("/").includes("..");
}

function validateContent(body) {
  if (!body || !Array.isArray(body.hero_slides) || body.hero_slides.length !== 4 ||
      !Array.isArray(body.footer_images) || body.footer_images.length !== 5) return null;

  const heroSlides = body.hero_slides.map((slide, index) => {
    if (!slide || typeof slide !== "object" ||
        !validImage(slide.desktop_image) || !validImage(slide.mobile_image) ||
        !DESTINATIONS.has(slide.link_target) ||
        typeof slide.cta_label !== "string" || !slide.cta_label.trim() || slide.cta_label.length > 32 ||
        (slide.size_guide !== undefined && (typeof slide.size_guide !== "string" || slide.size_guide.length > 500)) ||
        (slide.quality_guide !== undefined && (typeof slide.quality_guide !== "string" || slide.quality_guide.length > 500)) ||
        (slide.active !== undefined && typeof slide.active !== "boolean")) return null;
    return {
      desktop_image: slide.desktop_image,
      mobile_image: slide.mobile_image,
      link_target: slide.link_target,
        cta_label: slide.cta_label.trim(),
        size_guide: typeof slide.size_guide === "string" ? slide.size_guide.trim().slice(0, 500) : "",
        quality_guide: typeof slide.quality_guide === "string" ? slide.quality_guide.trim().slice(0, 500) : "",
        sort_order: index,
        active: slide.active !== false
    };
  });
  const footerImages = body.footer_images.map((image, index) => {
    if (!image || typeof image !== "object" || !validImage(image.image_url) ||
          typeof image.alt_text !== "string" || !image.alt_text.trim() || image.alt_text.length > 120 ||
          (image.active !== undefined && typeof image.active !== "boolean")) return null;
    return {
      image_url: image.image_url,
      alt_text: image.alt_text.trim(),
      sort_order: index,
      active: image.active !== false
    };
  });
  if (heroSlides.includes(null) || footerImages.includes(null)) return null;
  return { hero_slides: heroSlides, footer_images: footerImages };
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
    const response = await supabaseRequest(config, "store_config?select=hero_slides,footer_gallery_images&id=eq.true&limit=1");
    if (!response.ok) return sendJson(res, 502, { error: "Storefront content could not be loaded." });
    const rows = await response.json();
    return rows[0]
      ? sendJson(res, 200, {
        hero_slides: rows[0].hero_slides,
        footer_images: rows[0].footer_gallery_images
      })
      : sendJson(res, 404, { error: "Run the store configuration migration first." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter valid storefront content." });
  }
  const value = validateContent(body);
  if (!value) {
    return sendJson(res, 400, { error: "Provide exactly four valid banner slides and five valid footer photos." });
  }

  const response = await supabaseRequest(config, "store_config?id=eq.true", {
    method: "PATCH",
    body: { hero_slides: value.hero_slides, footer_gallery_images: value.footer_images },
    prefer: "return=representation"
  });
  if (!response.ok) {
    console.error("Admin storefront content update failed.", response.status);
    return sendJson(res, 502, { error: "Storefront content could not be saved." });
  }
  const rows = await response.json();
  return sendJson(res, 200, rows[0]
    ? { hero_slides: rows[0].hero_slides, footer_images: rows[0].footer_gallery_images }
    : value);
};
