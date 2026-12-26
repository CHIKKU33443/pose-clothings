const { randomUUID } = require("node:crypto");
const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody
} = require("../../lib/admin");

const BUCKET = "product-images";
const UPLOAD_SCOPES = {
  product: "products",
  hero: "store/hero",
  footer: "store/footer",
  category: "categories"
};
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;

  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  try {
    if (!await requireAdmin(req, res, config)) return;
    const body = await readJsonBody(req);
    const extension = IMAGE_TYPES.get(body.content_type);
    if (!extension) return sendJson(res, 400, { error: "Choose a JPEG, PNG, or WebP image." });
    const scope = body.scope || "product";
    const folder = UPLOAD_SCOPES[scope];
    if (!folder) return sendJson(res, 400, { error: "Choose a valid image upload scope." });

    const objectPath = `${folder}/${randomUUID()}.${extension}`;
    const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(
      `${config.url}/storage/v1/object/upload/sign/${BUCKET}/${encodedPath}`,
      {
        method: "POST",
        headers: {
          apikey: config.serviceKey,
          Authorization: `Bearer ${config.serviceKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ upsert: false })
      }
    );
    if (!response.ok) {
      console.error("Supabase signed image upload URL request failed.", response.status);
      return sendJson(res, 502, { error: "Could not prepare image upload. Check the Supabase storage setup." });
    }

    const signed = await response.json();
    const signedPath = signed.signedURL || signed.signedUrl || signed.url;
    if (typeof signedPath !== "string") {
      console.error("Supabase returned an invalid signed image upload URL.");
      return sendJson(res, 502, { error: "Could not prepare image upload. Try again." });
    }
    const uploadUrl = /^https:\/\//i.test(signedPath)
      ? signedPath
      : `${config.url}/storage/v1${signedPath.startsWith("/") ? signedPath : `/${signedPath}`}`;
    const expectedOrigin = new URL(config.url).origin;
    if (new URL(uploadUrl).origin !== expectedOrigin) {
      console.error("Supabase returned a signed upload URL for an unexpected host.");
      return sendJson(res, 502, { error: "Image upload could not be verified. Try again." });
    }

    return sendJson(res, 200, {
      upload_url: uploadUrl,
      public_url: `${config.url}/storage/v1/object/public/${BUCKET}/${encodedPath}`
    });
  } catch (error) {
    console.error("Admin image upload preparation failed.", error);
    return sendJson(res, 503, { error: "Image upload is temporarily unavailable." });
  }
};
