const { getConfig, sendJson } = require("../lib/admin");
const { loadCatalog } = require("../lib/catalog");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const catalog = await loadCatalog(getConfig());
    return sendJson(res, 200, catalog);
  } catch (error) {
    console.error("Public product catalogue is unavailable.", error);
    return sendJson(res, 503, { error: "The product catalogue is temporarily unavailable." });
  }
};
