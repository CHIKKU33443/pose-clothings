const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");
const { UUID } = require("../../lib/admin-products");

function slugify(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function validImage(value) {
  return typeof value === "string" && value.length <= 1000 &&
    (/^assets\/[A-Za-z0-9._/-]+$/.test(value) && !value.split("/").includes("..") ||
      /^https:\/\/[^\s"'<>]+$/i.test(value));
}

function categoryFields(body, partial) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const result = {};
  if (!partial || Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 60) return null;
    result.name = body.name.trim();
  }
  if (!partial || Object.hasOwn(body, "slug")) {
    const slug = typeof body.slug === "string" && body.slug.trim() ? slugify(body.slug) : slugify(body.name || "");
    if (!slug) return null;
    result.slug = slug;
  }
  if (Object.hasOwn(body, "image_url")) {
    if (body.image_url !== "" && !validImage(body.image_url)) return null;
    result.image_url = body.image_url;
  } else if (!partial) {
    result.image_url = "";
  }
  if (Object.hasOwn(body, "sort_order")) {
    if (!Number.isInteger(Number(body.sort_order)) || Number(body.sort_order) < 0 || Number(body.sort_order) > 10000) return null;
    result.sort_order = Number(body.sort_order);
  } else if (!partial) {
    result.sort_order = 0;
  }
  if (Object.hasOwn(body, "is_active")) {
    if (typeof body.is_active !== "boolean") return null;
    result.is_active = body.is_active;
  } else if (!partial) {
    result.is_active = true;
  }
  return result;
}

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

  if (req.method === "GET") {
    const response = await supabaseRequest(config, "categories?select=*&order=sort_order.asc,name.asc");
    if (!response.ok) return sendJson(res, 502, { error: "Categories could not be loaded." });
    return sendJson(res, 200, await response.json());
  }

  const id = typeof req.query.id === "string" ? req.query.id : "";
  if (req.method !== "POST" && !UUID.test(id)) return sendJson(res, 400, { error: "A valid category ID is required." });
  if (req.method === "DELETE") {
    const response = await supabaseRequest(config, `categories?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
      prefer: "return=representation"
    });
    if (!response.ok) return sendJson(res, 502, { error: "Category could not be deleted." });
    const rows = await response.json();
    if (!rows.length) return sendJson(res, 404, { error: "Category not found." });
    return sendJson(res, 200, { ok: true });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: "Enter valid category data." });
  }
  const fields = categoryFields(body, req.method === "PATCH");
  if (!fields) return sendJson(res, 400, { error: "Check the category name, slug, image, status, and ordering." });
  const response = req.method === "POST"
    ? await supabaseRequest(config, "categories", {
      method: "POST",
      body: fields,
      prefer: "return=representation"
    })
    : await supabaseRequest(config, `categories?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: fields,
      prefer: "return=representation"
    });
  if (!response.ok) {
    console.error("Admin category save failed.", response.status, (await response.text()).slice(0, 500));
    return sendJson(res, 409, { error: "Category could not be saved. Check that its slug is unique." });
  }
  const rows = await response.json();
  if (!rows[0]) return sendJson(res, 404, { error: "Category not found." });
  if (req.method === "PATCH" && fields.name) {
    const productSync = await supabaseRequest(config, `products?category_id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { category: fields.name },
      prefer: "return=minimal"
    });
    if (!productSync.ok) {
      console.error("Category was saved but linked products could not be synchronized.", productSync.status);
      return sendJson(res, 502, { error: "Category was saved, but its products could not be synchronized." });
    }
  }
  return sendJson(res, req.method === "POST" ? 201 : 200, rows[0]);
};
