const { getConfig, sendJson } = require("../../lib/admin");
const { loadCatalog } = require("../../lib/catalog");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  if (!id || id.length > 140) return sendJson(res, 400, { error: "A valid product ID or slug is required." });
  try {
    const catalog = await loadCatalog(getConfig());
    const product = catalog.products.find((item) =>
      item.id === id || item.databaseId === id || item.slug === id
    );
    if (!product) return sendJson(res, 404, { error: "Product not found." });
    return sendJson(res, 200, product);
  } catch (error) {
    console.error("Public product detail is unavailable.", error);
    return sendJson(res, 503, { error: "Product details are temporarily unavailable." });
  }
};
