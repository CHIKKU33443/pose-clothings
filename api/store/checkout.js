const { getConfig, sendJson, requireSameOrigin, readJsonBody, supabaseRequest } = require("../../lib/admin");

const MAX_ORDER_ITEMS = 30;
const MAX_ITEM_QUANTITY = 10;
const STATE_NAMES = new Set([
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
  "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
  "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
  "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh",
  "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh",
  "Lakshadweep", "Puducherry"
]);

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validLegacyId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

function parseItems(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ORDER_ITEMS) return null;
  const items = [];
  const merged = new Map();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const productReference = clean(item.product_id, 80);
    const productId = validUuid(productReference) ? productReference : "";
    const legacyId = validUuid(productReference) ? clean(item.legacy_id, 80) : productReference || clean(item.legacy_id, 80);
    const variantId = item.variant_id == null ? "" : clean(item.variant_id, 36);
    const size = clean(item.size, 12).toUpperCase();
    if (typeof item.quantity === "boolean" || (typeof item.quantity === "string" && !item.quantity.trim())) return null;
    const quantity = Number(item.quantity);
    if ((!productId && !validLegacyId(legacyId)) || (legacyId && !validLegacyId(legacyId)) ||
        (variantId && !validUuid(variantId)) ||
        !/^(XS|S|M|L|XL|XXL|XXXL|FREE SIZE)$/.test(size) ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) return null;
    const key = `${productId || `legacy:${legacyId}`}:${size}`;
    const current = merged.get(key) || { productId, legacyId, variantId, size, quantity: 0 };
    if (variantId && current.variantId && variantId !== current.variantId) return null;
    if (variantId) current.variantId = variantId;
    current.quantity += quantity;
    if (current.quantity > MAX_ITEM_QUANTITY) return null;
    merged.set(key, current);
  }
  merged.forEach((item) => items.push(item));
  return items;
}

async function getShippingSettings(config) {
  const response = await supabaseRequest(config, "store_settings?select=value&key=eq.shipping&limit=1");
  if (!response.ok) throw new Error("Shipping settings could not be loaded.");
  const rows = await response.json();
  const settings = rows[0] && rows[0].value;
  if (!settings || !Number.isFinite(Number(settings.kerala_fee)) || !Number.isFinite(Number(settings.rest_of_india_fee))) {
    throw new Error("Shipping settings are incomplete.");
  }
  return {
    ...settings,
    free_shipping_threshold: Number(settings.free_shipping_threshold ?? 999),
    low_stock_threshold: Number(settings.low_stock_threshold ?? 3),
    whatsapp_number: settings.whatsapp_number || "917025319976"
  };
}

async function loadCart(config, inputItems) {
  const items = parseItems(inputItems);
  if (!items) return { error: "Check the cart items and quantities, then try again." };
  const ids = [...new Set(items.map((item) => item.productId).filter(Boolean))];
  const legacyIds = [...new Set(items.map((item) => item.legacyId).filter(Boolean))];
  const productResponses = await Promise.all([
    ...(ids.length ? [supabaseRequest(
      config,
      `products?select=id,legacy_id,name,is_active,color,selling_price&id=in.(${ids.map((id) => `"${id}"`).join(",")})&is_active=eq.true&limit=${ids.length}`
    )] : []),
    ...(legacyIds.length ? [supabaseRequest(
      config,
      `products?select=id,legacy_id,name,is_active,color,selling_price&legacy_id=in.(${legacyIds.map((id) => `"${id}"`).join(",")})&is_active=eq.true&limit=${legacyIds.length}`
    )] : [])
  ]);
  if (productResponses.some((response) => !response.ok)) throw new Error("The product catalogue could not be checked.");
  const products = (await Promise.all(productResponses.map((response) => response.json()))).flat();
  const resolvedByVariant = new Map();

  for (const item of items) {
    const product = products.find((entry) => item.productId
      ? entry.id === item.productId
      : entry.legacy_id === item.legacyId);
    if (!product || !product.is_active) return { error: "A product in your bag is no longer available. Refresh the page and check your bag." };
    const key = `${product.id}:${item.size}`;
    const resolved = resolvedByVariant.get(key) || { ...item, product };
    if (item.variantId && resolved.variantId && item.variantId !== resolved.variantId) {
      return { error: `We could not verify the ${item.size} stock option for ${product.name}. Please refresh your bag.` };
    }
    if (item.variantId) resolved.variantId = item.variantId;
    resolved.quantity += resolvedByVariant.has(key) ? item.quantity : 0;
    if (resolved.quantity > MAX_ITEM_QUANTITY) return { error: "A size exceeds the 10-item order limit." };
    resolvedByVariant.set(key, resolved);
  }

  const resolvedItemsByProduct = [...resolvedByVariant.values()];
  const productIds = [...new Set(resolvedItemsByProduct.map((item) => item.product.id))];
  const variantResponse = await supabaseRequest(
    config,
    `product_variants?select=id,product_id,size,stock_qty,sku&product_id=in.(${productIds.map((id) => `"${id}"`).join(",")})`
  );
  if (!variantResponse.ok) throw new Error("The product catalogue could not be checked.");
  const variants = await variantResponse.json();
  const resolvedItems = [];

  for (const item of resolvedItemsByProduct) {
    const product = item.product;
    const matches = variants.filter((variant) =>
      variant.product_id === product.id &&
      String(variant.size).toUpperCase() === item.size &&
      (!item.variantId || variant.id === item.variantId)
    );
    if (matches.length !== 1) return { error: `We could not verify the ${item.size} stock option for ${product.name}. Please contact us on WhatsApp.` };
    const variant = matches[0];
    if (!Number.isInteger(Number(variant.stock_qty)) || Number(variant.stock_qty) < item.quantity) {
      return { error: `${product.name} (${item.size}) does not have enough stock right now.` };
    }
    resolvedItems.push({
      product_id: product.id,
      variant_id: variant.id,
      sku: clean(variant.sku, 64),
      product_name: clean(product.name, 120),
      size: item.size,
      color: clean(product.color, 40),
      quantity: item.quantity,
      unit_price: Number(product.selling_price)
    });
  }
  return { items: resolvedItems };
}

function calculateDiscount(coupon, subtotal) {
  if (!coupon || !coupon.active) return null;
  const now = Date.now();
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) return null;
  if (coupon.ends_at && new Date(coupon.ends_at).getTime() < now) return null;
  if (subtotal < Number(coupon.minimum_order || 0)) return null;
  const amount = coupon.discount_type === "percent"
    ? subtotal * Number(coupon.value) / 100
    : Number(coupon.value);
  return Math.round(Math.min(subtotal, amount) * 100) / 100;
}

async function resolveCoupon(config, code, subtotal) {
  if (!code) return { code: null, discount: 0 };
  const normalized = clean(code, 32).toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(normalized)) return { error: "Enter a valid coupon code." };
  const response = await supabaseRequest(
    config,
    `coupons?select=code,discount_type,value,minimum_order,active,starts_at,ends_at&code=eq.${encodeURIComponent(normalized)}&limit=1`
  );
  if (!response.ok) throw new Error("The coupon could not be checked.");
  const rows = await response.json();
  const discount = calculateDiscount(rows[0], subtotal);
  if (discount === null || discount <= 0) return { error: "This coupon is invalid, expired, inactive, or does not meet its minimum order." };
  return { code: normalized, discount };
}

async function calculateQuote(config, state, items, couponCode = "") {
  if (!STATE_NAMES.has(state)) return { error: "Choose a valid Indian state." };
  const cart = await loadCart(config, items);
  if (cart.error) return cart;
  const subtotal = Math.round(cart.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0) * 100) / 100;
  const shipping = await getShippingSettings(config);
  const standardShippingFee = Number(state === "Kerala" ? shipping.kerala_fee : shipping.rest_of_india_fee);
  const freeShipping = subtotal >= shipping.free_shipping_threshold;
  const shippingFee = freeShipping ? 0 : standardShippingFee;
  const coupon = await resolveCoupon(config, couponCode, subtotal);
  if (coupon.error) return coupon;
  const total = Math.round((subtotal - coupon.discount + shippingFee) * 100) / 100;
  return {
    items: cart.items,
    subtotal,
    shipping_fee: shippingFee,
    shipping_status: freeShipping ? "FREE" : "FEE",
    free_shipping_threshold: shipping.free_shipping_threshold,
    discount_amount: coupon.discount,
    coupon_code: coupon.code,
    total,
    shipping
  };
}

async function readInsertedOrder(res, response) {
  if (!response.ok) {
    console.error("Checkout database request failed.", response.status);
    sendJson(res, 502, { error: "We could not save your order. Please try again or contact us on WhatsApp." });
    return null;
  }
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows[0]) {
    sendJson(res, 502, { error: "The order was not returned by the database. Please contact us before retrying." });
    return null;
  }
  return rows[0];
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (req.method === "GET") {
    if (new URL(req.url, `https://${req.headers.host || "localhost"}`).searchParams.get("action") !== "shipping") {
      return sendJson(res, 400, { error: "Choose a valid checkout action." });
    }
    try {
      const config = getConfig();
      const shipping = await getShippingSettings(config);
      return sendJson(res, 200, shipping);
    } catch (error) {
      console.error("Public shipping settings could not be loaded.", error);
      return sendJson(res, 503, { error: "Shipping information is temporarily unavailable." });
    }
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;

  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Online checkout is not configured yet." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: "Enter valid checkout information." });
  }
  if (clean(body.website, 120)) return sendJson(res, 400, { error: "The order request could not be accepted." });

  try {
    if (body.action === "shipping") {
      if (!STATE_NAMES.has(body.state)) return sendJson(res, 400, { error: "Choose a valid Indian state." });
      const shipping = await getShippingSettings(config);
      let subtotal = 0;
      if (Array.isArray(body.items) && body.items.length) {
        const cart = await loadCart(config, body.items);
        if (cart.error) return sendJson(res, 400, { error: cart.error });
        subtotal = cart.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      }
      const freeShipping = subtotal >= shipping.free_shipping_threshold;
      return sendJson(res, 200, {
        shipping_fee: freeShipping ? 0 : Number(body.state === "Kerala" ? shipping.kerala_fee : shipping.rest_of_india_fee),
        shipping_status: freeShipping ? "FREE" : "FEE",
        free_shipping_threshold: shipping.free_shipping_threshold,
        whatsapp_number: shipping.whatsapp_number,
        dispatch_window: shipping.dispatch_window,
        delivery_window: body.state === "Kerala" ? shipping.kerala_delivery_window : shipping.rest_of_india_delivery_window,
        carrier: shipping.carrier
      });
    }

    if (body.action === "availability") {
      const cart = await loadCart(config, body.items);
      if (cart.error) return sendJson(res, 400, { error: cart.error });
      return sendJson(res, 200, { available: true });
    }

    if (body.action === "coupon") {
      const cart = await loadCart(config, body.items);
      if (cart.error) return sendJson(res, 400, { error: cart.error });
      const subtotal = cart.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      const coupon = await resolveCoupon(config, body.code, subtotal);
      if (coupon.error) return sendJson(res, 400, { error: coupon.error });
      return sendJson(res, 200, { code: coupon.code, discount_amount: coupon.discount });
    }

    if (body.action !== "order") return sendJson(res, 400, { error: "Choose a valid checkout action." });
    const customerName = clean(body.customer_name, 120);
    const phone = clean(body.customer_phone, 30);
    const email = clean(body.customer_email, 254);
    const address = clean(body.address, 300);
    const city = clean(body.city, 100);
    const district = clean(body.district, 100);
    const state = clean(body.state, 80);
    const pincode = clean(body.pincode, 6);
    if (!customerName || !/^[+()\d\s-]{7,30}$/.test(phone) || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
        !address || !city || !district || !STATE_NAMES.has(state) || !/^\d{6}$/.test(pincode) ||
        body.privacy_consent !== true) {
      return sendJson(res, 400, { error: "Complete your contact, delivery details and privacy consent before placing the order request." });
    }

    const quote = await calculateQuote(config, state, body.items, body.coupon_code);
    if (quote.error) return sendJson(res, 400, { error: quote.error });
    const deliveryAddress = [address, city, district, state, pincode].join(", ");
    const payload = {
      customer_name: customerName,
      customer_phone: phone,
      customer_email: email || null,
      delivery_address: deliveryAddress,
      items: quote.items,
      subtotal: quote.subtotal,
      shipping_fee: quote.shipping_fee,
      discount_amount: quote.discount_amount,
      coupon_code: quote.coupon_code,
      status: "pending",
      payment_status: "unpaid",
      source: "website",
      notes: "Customer requested WhatsApp order confirmation.",
      consent_at: new Date().toISOString()
    };
    const response = await supabaseRequest(config, "orders", {
      method: "POST",
      body: payload,
      prefer: "return=representation"
    });
    const order = await readInsertedOrder(res, response);
    if (!order) return;
    return sendJson(res, 201, {
      id: order.id,
      order_number: order.order_number,
      items: quote.items.map(({ product_id, ...item }) => item),
      subtotal: quote.subtotal,
      shipping_fee: quote.shipping_fee,
      shipping_status: quote.shipping_status,
      free_shipping_threshold: quote.free_shipping_threshold,
      whatsapp_number: quote.shipping.whatsapp_number,
      discount_amount: quote.discount_amount,
      coupon_code: quote.coupon_code,
      total: quote.total,
      customer_name: customerName,
      customer_phone: phone,
      delivery_address: deliveryAddress,
      delivery_window: state === "Kerala" ? quote.shipping.kerala_delivery_window : quote.shipping.rest_of_india_delivery_window,
      dispatch_window: quote.shipping.dispatch_window,
      carrier: quote.shipping.carrier
    });
  } catch (error) {
    console.error("Checkout request failed.", error);
    return sendJson(res, 503, { error: "Checkout is temporarily unavailable. Please try again or contact us on WhatsApp." });
  }
};
