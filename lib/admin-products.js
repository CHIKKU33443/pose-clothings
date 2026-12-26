const { supabaseRequest } = require("./admin");

const PRODUCT_SIZES = new Set(["XS", "S", "M", "L", "XL", "XXL", "XXXL", "FREE SIZE"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function inFilter(ids) {
  return `(${ids.map((id) => `"${id}"`).join(",")})`;
}

async function readRows(config, path) {
  const response = await supabaseRequest(config, path);
  if (!response.ok) {
    console.error("Admin product query failed.", response.status);
    throw new Error("Could not load products from the database.");
  }
  return response.json();
}

function number(value, min, max) {
  if (typeof value === "boolean" || (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function validateProduct(body, productId) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const sellingPrice = number(body.selling_price ?? body.price, 0, 10000000);
  const mrpInput = body.mrp ?? body.compare_at_price;
  const mrp = mrpInput === "" || mrpInput === null || mrpInput === undefined
    ? sellingPrice
    : number(mrpInput, 0, 10000000);
  const isActive = body.is_active ?? body.active ?? false;
  const fit = body.fit || "regular";
  const collection = body.collection || "all-products";
  const color = typeof body.color === "string" ? body.color.trim() : "Black";
  const descriptionInput = body.description ?? body.details ?? "";
  const description = typeof descriptionInput === "string" ? descriptionInput.trim() : null;
  const sizeChart = typeof body.size_chart === "string" ? body.size_chart.trim() : "";
  const fabricGsm = body.fabric_gsm === "" || body.fabric_gsm === null || body.fabric_gsm === undefined
    ? null
    : number(body.fabric_gsm, 0, 10000);
  const sku = typeof body.sku === "string" ? body.sku.trim() : "";
  const legacyId = body.legacy_id === "" || body.legacy_id === null || body.legacy_id === undefined
    ? null
    : typeof body.legacy_id === "string" ? body.legacy_id.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const categoryId = body.category_id === "" || body.category_id === null || body.category_id === undefined
    ? null
    : typeof body.category_id === "string" ? body.category_id.trim() : "";
  const washCare = typeof body.wash_care === "string" ? body.wash_care.trim() : "";
  const shippingInfo = typeof body.shipping_info === "string" ? body.shipping_info.trim() : "";
  const featured = body.is_featured === undefined ? false : body.is_featured;
  const sortOrder = body.sort_order === undefined ? 0 : number(body.sort_order, 0, 100000);

  if (!name || name.length > 120 || !category || category.length > 60 || sellingPrice === null || mrp === null ||
      mrp < sellingPrice || (fabricGsm !== null && !Number.isInteger(fabricGsm)) ||
      !["regular", "oversized"].includes(fit) || !["new-collection", "all-products"].includes(collection) ||
      !color || color.length > 40 || description === null || description.length > 2000 || sizeChart.length > 1000 ||
      sku.length > 64 || typeof isActive !== "boolean" || slug.length > 120 ||
      (slug && !/^[A-Za-z0-9-]+$/.test(slug)) ||
      (categoryId !== null && !UUID.test(categoryId)) ||
      washCare.length > 2000 || shippingInfo.length > 1000 ||
      typeof featured !== "boolean" || sortOrder === null || !Number.isInteger(sortOrder) ||
      (legacyId !== null && !/^[A-Za-z0-9_-]{1,80}$/.test(legacyId))) {
    return null;
  }

  const variants = body.variants === undefined ? [] : body.variants;
  if (!Array.isArray(variants) || variants.length > 20 || variants.some((variant) => {
    const size = String(variant && variant.size || "").trim().toUpperCase();
    const stock = number(variant && (variant.stock_qty ?? variant.stock), 0, 100000);
    return !PRODUCT_SIZES.has(size) || stock === null || !Number.isInteger(stock) ||
      (variant.sku !== undefined && String(variant.sku).trim().length > 64);
  })) return null;
  const seenSizes = new Set();
  for (const variant of variants) {
    const size = String(variant.size).trim().toUpperCase();
    if (seenSizes.has(size)) return null;
    seenSizes.add(size);
  }

  const images = body.images === undefined ? [] : body.images;
  const primaryCount = Array.isArray(images)
    ? images.filter((image) => image && typeof image === "object" && image.is_primary === true).length
    : 0;
  if (!Array.isArray(images) || images.length > 8 || primaryCount > 1 || images.some((image) => {
    const imageUrl = typeof image === "string" ? image : image && image.image_url;
    if (typeof imageUrl !== "string" || imageUrl.length > 1000) return true;
    const localAsset = /^assets\/[A-Za-z0-9._/-]+$/.test(imageUrl) && !imageUrl.split("/").includes("..");
    const remoteImage = /^https:\/\/[^\s"'<>]+$/i.test(imageUrl);
    return !localAsset && !remoteImage;
  })) return null;

  return {
    productId,
    product: {
      legacy_id: legacyId,
      name,
      category,
      collection,
      color,
      fit,
      sku,
      mrp,
      selling_price: sellingPrice,
      fabric_gsm: fabricGsm,
      description,
      size_chart: sizeChart,
      is_active: isActive,
      ...(slug ? { slug } : {}),
      ...(categoryId !== null ? { category_id: categoryId } : {}),
      wash_care: washCare,
      shipping_info: shippingInfo,
      is_featured: featured,
      sort_order: sortOrder
    },
    variants: variants.map((variant) => ({
      size: String(variant.size).trim().toUpperCase(),
      stock_qty: Number(variant.stock_qty ?? variant.stock),
      sku: typeof variant.sku === "string" ? variant.sku.trim() : ""
    })),
    images: images.map((image, index) => ({
      image_url: typeof image === "string" ? image : image.image_url,
      sort_order: index,
      is_primary: primaryCount ? typeof image === "object" && image.is_primary === true : index === 0
    }))
  };
}

async function getAdminProducts(config) {
  const products = await readRows(
    config,
    "products?select=*&order=updated_at.desc&limit=500"
  );
  if (!products.length) return { products: [], auditLogs: [] };
  const ids = products.map((product) => product.id);
  const filter = inFilter(ids);
  const [variants, images, auditLogs] = await Promise.all([
    readRows(config, `product_variants?select=id,product_id,size,stock_qty,sku&product_id=in.${filter}&order=size.asc`),
    readRows(config, `product_images?select=id,product_id,image_url,sort_order,is_primary&product_id=in.${filter}&order=sort_order.asc`),
    readRows(config, `stock_audit_logs?select=id,product_id,variant_id,delta,reason,created_at&product_id=in.${filter}&order=created_at.desc&limit=100`)
  ]);
  const variantsByProduct = new Map();
  const imagesByProduct = new Map();
  variants.forEach((variant) => {
    const list = variantsByProduct.get(variant.product_id) || [];
    list.push({ ...variant, color: products.find((item) => item.id === variant.product_id).color });
    variantsByProduct.set(variant.product_id, list);
  });
  images.forEach((image) => {
    const list = imagesByProduct.get(image.product_id) || [];
    list.push(image);
    imagesByProduct.set(image.product_id, list);
  });
  return {
    products: products.map((product) => {
      const productVariants = variantsByProduct.get(product.id) || [];
      const productImages = (imagesByProduct.get(product.id) || []).sort((a, b) => a.sort_order - b.sort_order);
      return {
        ...product,
        active: product.is_active,
        price: Number(product.selling_price),
        compare_at_price: Number(product.mrp),
        details: product.description,
        variants: productVariants.map((variant) => ({
          id: variant.id,
          size: variant.size,
          color: variant.color,
          sku: variant.sku || "",
          stock: Number(variant.stock_qty),
          stock_qty: Number(variant.stock_qty)
        })),
        images: productImages.map((image) => image.image_url),
        image_records: productImages
      };
    }),
    auditLogs
  };
}

async function saveProduct(config, input, productId) {
  if (productId && !UUID.test(productId)) return { error: "A valid product ID is required.", status: 400 };
  const validated = validateProduct(input, productId || null);
  if (!validated) {
    return { error: "Check the product name, category, price, specs, images, and size stock values.", status: 400 };
  }
  const response = await supabaseRequest(config, "rpc/save_product", {
    method: "POST",
    body: {
      p_product_id: validated.productId,
      p_product: validated.product,
      p_variants: validated.variants,
      p_images: validated.images
    }
  });
  if (!response.ok) {
    console.error("Admin product save failed.", response.status, (await response.text()).slice(0, 500));
    return { error: "The product could not be saved. Check the database migration and try again.", status: 502 };
  }
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows[0]) {
    return { error: "The database did not return the saved product.", status: 502 };
  }
  return { product: rows[0], status: productId ? 200 : 201 };
}

module.exports = { PRODUCT_SIZES, UUID, getAdminProducts, saveProduct, readRows };
