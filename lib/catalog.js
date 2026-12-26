const { supabaseRequest } = require("./admin");

function inFilter(ids) {
  return `(${ids.map((id) => `"${id}"`).join(",")})`;
}

async function loadCatalog(config) {
  const productResponse = await supabaseRequest(
    config,
    "products?select=id,legacy_id,name,slug,collection,category,category_id,color,fit,sku,mrp,selling_price,fabric_gsm,description,wash_care,shipping_info,is_featured,sort_order,is_active,size_chart,created_at&order=sort_order.asc,created_at.asc&limit=500"
  );
  if (!productResponse.ok) {
    console.error("Public product catalogue request failed.", productResponse.status);
    throw new Error("The product catalogue is temporarily unavailable.");
  }
  const allRecords = await productResponse.json();
  const managedLegacyIds = allRecords.map((product) => product.legacy_id).filter(Boolean);
  const records = allRecords.filter((product) => product.is_active);
  if (!records.length) return { products: [], managedLegacyIds };

  const ids = records.map((product) => product.id);
  const filter = inFilter(ids);
  const [variantResponse, imageResponse, categoryResponse] = await Promise.all([
    supabaseRequest(config, `product_variants?select=id,product_id,size,stock_qty,sku&product_id=in.${filter}&order=size.asc`),
    supabaseRequest(config, `product_images?select=id,product_id,image_url,sort_order,is_primary&product_id=in.${filter}&order=sort_order.asc`),
    supabaseRequest(config, "categories?select=id,name,slug")
  ]);
  if (!variantResponse.ok || !imageResponse.ok || !categoryResponse.ok) {
    console.error("Public product inventory, image, or category request failed.", variantResponse.status, imageResponse.status, categoryResponse.status);
    throw new Error("Product inventory, images, or categories are temporarily unavailable.");
  }
  const [variants, images, categories] = await Promise.all([
    variantResponse.json(),
    imageResponse.json(),
    categoryResponse.json()
  ]);
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const variantsByProduct = new Map();
  const imagesByProduct = new Map();
  variants.forEach((variant) => {
    const list = variantsByProduct.get(variant.product_id) || [];
    list.push(variant);
    variantsByProduct.set(variant.product_id, list);
  });
  images.forEach((image) => {
    const list = imagesByProduct.get(image.product_id) || [];
    list.push(image);
    imagesByProduct.set(image.product_id, list);
  });

  return {
    managedLegacyIds,
    products: records.map((product) => {
      const productVariants = (variantsByProduct.get(product.id) || []).map((variant) => ({
        id: variant.id,
        size: variant.size.toUpperCase() === "FREE SIZE" ? "Free Size" : variant.size,
        color: product.color,
        sku: variant.sku || "",
        available: Number(variant.stock_qty) > 0
      }));
      const productImages = (imagesByProduct.get(product.id) || []).sort((a, b) => a.sort_order - b.sort_order);
      return {
        id: product.legacy_id || product.id,
        databaseId: product.id,
        title: product.name,
        slug: product.slug,
        collection: product.collection,
        category: categoriesById.get(product.category_id)?.name || product.category,
        categoryId: product.category_id,
        categorySlug: categoriesById.get(product.category_id)?.slug || "",
        color: product.color,
        fit: product.fit,
        featured: product.is_featured,
        sortOrder: product.sort_order,
        sku: product.sku || "",
        price: Number(product.selling_price),
        compareAtPrice: Number(product.mrp) > Number(product.selling_price) ? Number(product.mrp) : null,
        mrp: Number(product.mrp),
        fabricGsm: product.fabric_gsm,
        soldOut: productVariants.length === 0 || productVariants.every((variant) => !variant.available),
        sizes: productVariants.map((variant) => variant.size),
        unavailableSizes: productVariants.filter((variant) => !variant.available).map((variant) => variant.size),
        variants: productVariants,
        images: productImages.map((image) => image.image_url),
        imageRecords: productImages,
        details: product.description || "",
        sizeChart: product.size_chart || "",
        washCare: product.wash_care || "",
        shippingInfo: product.shipping_info || ""
      };
    })
  };
}

module.exports = { loadCatalog };
