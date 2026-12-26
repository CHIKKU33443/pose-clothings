const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  supabaseRequest
} = require("../../../../../lib/admin");
const { UUID } = require("../../../../../lib/admin-products");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (req.method !== "DELETE") {
    res.setHeader("Allow", "DELETE");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;
  const productId = typeof req.query.id === "string" ? req.query.id : "";
  const imageId = typeof req.query.imageId === "string" ? req.query.imageId : "";
  if (!UUID.test(productId) || !UUID.test(imageId)) return sendJson(res, 400, { error: "Valid product and image IDs are required." });
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  if (!await requireAdmin(req, res, config)) return;
  const lookup = await supabaseRequest(
    config,
    `product_images?select=id,product_id,image_url&id=eq.${encodeURIComponent(imageId)}&product_id=eq.${encodeURIComponent(productId)}&limit=1`
  );
  if (!lookup.ok) return sendJson(res, 502, { error: "Product image could not be loaded." });
  const rows = await lookup.json();
  if (!rows[0]) return sendJson(res, 404, { error: "Product image not found." });

  const imageUrl = rows[0].image_url;
  const publicPrefix = `${config.url}/storage/v1/object/public/`;
  let storageObject = null;
  if (imageUrl.startsWith(publicPrefix)) {
    const path = imageUrl.slice(publicPrefix.length).split("/");
    const bucket = path.shift();
    if (!["product-images", "pose-product-images"].includes(bucket) || !path.length) {
      return sendJson(res, 400, { error: "This image URL is not stored in a supported product image bucket." });
    }
    try {
      storageObject = {
        bucket,
        path: path.map((part) => encodeURIComponent(decodeURIComponent(part))).join("/")
      };
    } catch (error) {
      return sendJson(res, 400, { error: "The stored image URL is malformed." });
    }
  }

  const deletion = await supabaseRequest(config, "rpc/delete_product_image", {
    method: "POST",
    body: { p_product_id: productId, p_image_id: imageId }
  });
  if (!deletion.ok) {
    console.error("Product image database deletion failed.", deletion.status);
    return sendJson(res, 502, { error: "The product image record could not be deleted." });
  }
  const deletedImage = await deletion.json();
  if (storageObject) {
    const storageDelete = await fetch(`${config.url}/storage/v1/object/${storageObject.bucket}/${storageObject.path}`, {
      method: "DELETE",
      headers: { apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}` }
    });
    if (!storageDelete.ok && storageDelete.status !== 404) {
      console.error("Supabase product image object cleanup failed.", storageDelete.status);
      return sendJson(res, 200, {
        id: imageId,
        deleted: true,
        warning: "The image was removed from the product, but its storage file could not be cleaned up."
      });
    }
  }
  return sendJson(res, 200, deletedImage);
};
