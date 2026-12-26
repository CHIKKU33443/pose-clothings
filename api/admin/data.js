const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");
const { saveProduct } = require("../../lib/admin-products");

const RESOURCES = new Set(["products", "orders", "returns", "coupons", "shipping"]);
const PRODUCT_SIZES = new Set(["XS", "S", "M", "L", "XL", "XXL", "XXXL", "FREE SIZE"]);
const ORDER_STATUSES = new Set(["pending", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
const RETURN_STATUSES = new Set(["requested", "approved", "rejected", "received", "refunded", "closed"]);

function text(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function number(value, min = 0, max = 10000000) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function validId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validVariants(value) {
  return Array.isArray(value) && value.length <= 100 && value.every((variant) =>
    variant &&
    typeof variant === "object" &&
    PRODUCT_SIZES.has(text(variant.size, 12).toUpperCase()) &&
    text(variant.color, 40) &&
    Number.isInteger(number(variant.stock, 0, 100000)) &&
    (!variant.sku || text(variant.sku, 64))
  );
}

function productPayload(body, partial = false) {
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(body, "name")) {
    result.name = text(body.name, 120);
    if (!result.name) return null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "legacy_id")) {
    result.legacy_id = body.legacy_id === "" || body.legacy_id === null
      ? null
      : text(body.legacy_id, 80);
    if (result.legacy_id !== null && !/^[A-Za-z0-9_-]{1,80}$/.test(result.legacy_id)) return null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "collection")) {
    if (!["new-collection", "all-products"].includes(body.collection)) return null;
    result.collection = body.collection;
  } else if (!partial) {
    result.collection = "all-products";
  }
  if (!partial || Object.prototype.hasOwnProperty.call(body, "category")) {
    result.category = text(body.category, 60);
    if (!result.category) return null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "color")) {
    result.color = text(body.color, 40);
    if (!result.color) return null;
  }
  else if (!partial) result.color = "Black";
  if (Object.prototype.hasOwnProperty.call(body, "fit")) {
    if (!["regular", "oversized"].includes(body.fit)) return null;
    result.fit = body.fit;
  } else if (!partial) {
    result.fit = "regular";
  }
  if (Object.prototype.hasOwnProperty.call(body, "details")) result.details = text(body.details, 2000);
  else if (!partial) result.details = "";
  if (Object.prototype.hasOwnProperty.call(body, "size_chart")) result.size_chart = text(body.size_chart, 1000);
  else if (!partial) result.size_chart = "";
  if (!partial || Object.prototype.hasOwnProperty.call(body, "price")) {
    result.price = number(body.price);
    if (result.price === null) return null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "compare_at_price")) {
    result.compare_at_price = body.compare_at_price === "" || body.compare_at_price === null
      ? null
      : number(body.compare_at_price);
    if (result.compare_at_price === null && body.compare_at_price !== "" && body.compare_at_price !== null) return null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "sku")) result.sku = text(body.sku, 64) || null;
  if (Object.prototype.hasOwnProperty.call(body, "active")) {
    if (typeof body.active !== "boolean") return null;
    result.active = body.active;
  }
  if (Object.prototype.hasOwnProperty.call(body, "images")) {
    if (!Array.isArray(body.images) || body.images.length > 8) return null;
    const images = body.images.map((image) => text(image, 500));
    if (images.some((image) => {
      const localAsset = /^assets\/[A-Za-z0-9._/-]+$/.test(image) && !image.split("/").includes("..");
      const remoteImage = /^https:\/\/[^\s"'<>]+$/i.test(image);
      return !localAsset && !remoteImage;
    })) return null;
    result.images = images;
  } else if (!partial) {
    result.images = [];
  }
  if (Object.prototype.hasOwnProperty.call(body, "variants")) {
    if (!validVariants(body.variants)) return null;
    result.variants = body.variants.map((variant) => ({
      size: text(variant.size, 12).toUpperCase(),
      color: text(variant.color, 40),
      sku: text(variant.sku, 64),
      stock: number(variant.stock, 0, 100000)
    }));
  } else if (!partial) {
    result.variants = [];
  }
  return result;
}

function orderItems(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) return null;
  const items = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const productId = text(item.product_id, 36);
    const quantity = number(item.quantity, 1, 1000);
    const unitPrice = number(item.unit_price);
    const name = text(item.product_name, 120);
    if (!validId(productId) || !quantity || !Number.isInteger(quantity) || unitPrice === null || !name ||
        !PRODUCT_SIZES.has(text(item.size, 12).toUpperCase()) || !text(item.color, 40)) return null;
    items.push({
      product_id: productId,
      product_name: name,
      sku: text(item.sku, 64),
      size: text(item.size, 12).toUpperCase(),
      color: text(item.color, 40),
      quantity,
      unit_price: unitPrice
    });
  }
  return items;
}

async function respondWithSupabase(res, response, successStatus = 200, requireRepresentation = false) {
  const body = await response.text();
  if (!response.ok) {
    console.error("Supabase data request failed.", response.status);
    return sendJson(res, 502, { error: "The database request failed. Check the setup and try again." });
  }
  const parsed = body ? JSON.parse(body) : null;
  if (requireRepresentation && Array.isArray(parsed) && parsed.length === 0) {
    return sendJson(res, 404, { error: "The requested record was not found." });
  }
  return sendJson(res, successStatus, parsed);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }

  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (req.method !== "GET" && !requireSameOrigin(req, res)) return;
  if (!await requireAdmin(req, res, config)) return;

  const url = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  const resource = url.searchParams.get("resource");
  if (!RESOURCES.has(resource)) return sendJson(res, 400, { error: "Choose a supported admin resource." });
  const id = url.searchParams.get("id");
  const table = resource === "returns" ? "return_requests" : resource === "shipping" ? "store_settings" : resource;

  if (req.method === "GET") {
    const path = resource === "shipping"
      ? "store_settings?select=key,value&key=eq.shipping"
      : `${table}?select=*&order=created_at.desc&limit=200`;
    return respondWithSupabase(res, await supabaseRequest(config, path));
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: "Enter valid JSON data." });
  }

  if (req.method === "POST") {
    if (resource === "products") {
      const saved = await saveProduct(config, body, null);
      return sendJson(res, saved.status, saved.error ? { error: saved.error } : saved.product);
    }
    let payload;
    if (resource === "orders") {
      const items = orderItems(body.items);
      const customerName = text(body.customer_name, 120);
      const phone = text(body.customer_phone, 30);
      const address = text(body.delivery_address, 800);
      const shippingFee = number(body.shipping_fee);
      const email = text(body.customer_email, 254);
      if (!items || !customerName || !/^[+()\d\s-]{7,30}$/.test(phone) || !address || shippingFee === null ||
          (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return sendJson(res, 400, { error: "Provide customer name, valid phone, delivery address, items and shipping fee." });
      }
      payload = {
        customer_name: customerName,
        customer_phone: phone,
        customer_email: email || null,
        delivery_address: address,
        items,
        subtotal: items.reduce((total, item) => total + item.quantity * item.unit_price, 0),
        shipping_fee: shippingFee,
        status: "pending",
        payment_status: "unpaid",
        source: "manual",
        notes: text(body.notes, 1000)
      };
    } else if (resource === "returns") {
      if (!validId(body.order_id) || !text(body.reason, 1000)) {
        return sendJson(res, 400, { error: "Provide the order ID and return/exchange reason." });
      }
      payload = { order_id: body.order_id, reason: text(body.reason, 1000), status: "requested" };
    } else if (resource === "coupons") {
      const code = text(body.code, 32).toUpperCase();
      const type = body.discount_type;
      const value = number(body.value, 0.01);
      const minOrder = number(body.minimum_order || 0);
      if (body.active !== undefined && typeof body.active !== "boolean") {
        return sendJson(res, 400, { error: "Coupon active status must be true or false." });
      }
      if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !["percent", "fixed"].includes(type) || value === null ||
          (type === "percent" && value > 100) || minOrder === null) {
        return sendJson(res, 400, { error: "Check the coupon code, discount type, amount and minimum order." });
      }
      payload = {
        code,
        discount_type: type,
        value,
        minimum_order: minOrder,
        active: body.active !== false,
        starts_at: body.starts_at || null,
        ends_at: body.ends_at || null
      };
    } else {
      const settings = body.value;
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        return sendJson(res, 400, { error: "Shipping settings must be a JSON object." });
      }
      const keralaFee = number(settings.kerala_fee);
      const restFee = number(settings.rest_of_india_fee);
      const dispatchWindow = text(settings.dispatch_window, 80);
      const keralaDeliveryWindow = text(settings.kerala_delivery_window, 80);
      const restDeliveryWindow = text(settings.rest_of_india_delivery_window, 80);
      const carrier = text(settings.carrier, 80);
      if (keralaFee === null || restFee === null || !dispatchWindow || !keralaDeliveryWindow || !restDeliveryWindow || !carrier) {
        return sendJson(res, 400, { error: "Enter Kerala/rest-of-India shipping fees, dispatch/delivery times, and carrier." });
      }
      payload = {
        key: "shipping",
        value: {
          kerala_fee: keralaFee,
          rest_of_india_fee: restFee,
          dispatch_window: dispatchWindow,
          kerala_delivery_window: keralaDeliveryWindow,
          rest_of_india_delivery_window: restDeliveryWindow,
          carrier
        }
      };
      return respondWithSupabase(
        res,
        await supabaseRequest(config, "store_settings?on_conflict=key", {
          method: "POST",
          body: payload,
          prefer: "resolution=merge-duplicates,return=representation"
        }),
        201,
        true
      );
    }

    return respondWithSupabase(
      res,
      await supabaseRequest(config, `${table}`, { method: "POST", body: payload, prefer: "return=representation" }),
      201,
      true
    );
  }

  if (req.method === "PATCH") {
    if (!validId(id)) return sendJson(res, 400, { error: "A valid record ID is required." });
    let payload;
    if (resource === "products") {
      if (body.stock_delta !== undefined) {
        const size = text(body.size, 12).toUpperCase();
        const color = text(body.color, 40);
        const sku = text(body.sku, 64);
        if (![-1, 1].includes(body.stock_delta) ||         !PRODUCT_SIZES.has(size) || !color) {
          return sendJson(res, 400, { error: "Choose a valid product variant and adjust its stock by one." });
        }
        return respondWithSupabase(
          res,
          await supabaseRequest(config, "rpc/adjust_variant_stock", {
            method: "POST",
            body: {
              p_product_id: id,
              p_size: size,
              p_sku: sku,
              p_delta: body.stock_delta,
              p_stock_qty: null
            },
            prefer: "return=representation"
          }),
          200,
          true
        );
      }
      if (Object.keys(body).length === 1 && typeof (body.is_active ?? body.active) === "boolean") {
        const active = body.is_active ?? body.active;
        const response = await supabaseRequest(config, `products?id=eq.${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: { active, is_active: active },
          prefer: "return=representation"
        });
        return respondWithSupabase(res, response, 200, true);
      }
      const existingResponse = await supabaseRequest(config, `products?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
      if (!existingResponse.ok) return respondWithSupabase(res, existingResponse);
      const existingRows = await existingResponse.json();
      if (!existingRows[0]) return sendJson(res, 404, { error: "The requested record was not found." });
      const current = existingRows[0];
      const merged = {
        ...current,
        ...body,
        selling_price: body.selling_price ?? body.price ?? current.selling_price ?? current.price,
        mrp: body.mrp ?? body.compare_at_price ?? current.mrp ?? current.compare_at_price,
        description: body.description ?? body.details ?? current.description ?? current.details,
        is_active: body.is_active ?? body.active ?? current.is_active ?? current.active
      };
      const saved = await saveProduct(config, merged, id);
      return sendJson(res, saved.status, saved.error ? { error: saved.error } : saved.product);
    } else if (resource === "orders") {
      payload = {};
      if (body.status !== undefined) {
        if (!ORDER_STATUSES.has(body.status)) return sendJson(res, 400, { error: "Choose a valid order status." });
        return respondWithSupabase(
          res,
          await supabaseRequest(config, "rpc/set_order_status", {
            method: "POST",
            body: { p_order_id: id, p_status: body.status },
            prefer: "return=representation"
          }),
          200,
          true
        );
      }
      if (body.tracking_number !== undefined) {
        if (typeof body.tracking_number !== "string" || body.tracking_number.trim().length > 100) {
          return sendJson(res, 400, { error: "Tracking ID must be 100 characters or fewer." });
        }
        const orderResponse = await supabaseRequest(
          config,
          `orders?select=status&id=eq.${encodeURIComponent(id)}&limit=1`
        );
        if (!orderResponse.ok) return respondWithSupabase(res, orderResponse);
        const existingOrders = await orderResponse.json();
        if (!existingOrders[0]) return sendJson(res, 404, { error: "Order not found." });
        if (!["shipped", "delivered"].includes(existingOrders[0].status)) {
          return sendJson(res, 400, { error: "Add a tracking ID after the order is marked shipped." });
        }
        payload.tracking_number = body.tracking_number.trim() || null;
      }
    } else if (resource === "returns") {
      if (!RETURN_STATUSES.has(body.status)) return sendJson(res, 400, { error: "Choose a valid return status." });
      payload = { status: body.status };
    } else if (resource === "coupons") {
      const code = text(body.code, 32).toUpperCase();
      const value = number(body.value, 0.01);
      const minOrder = number(body.minimum_order || 0);
      if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !["percent", "fixed"].includes(body.discount_type) ||
          value === null || (body.discount_type === "percent" && value > 100) || minOrder === null ||
          typeof body.active !== "boolean") {
        return sendJson(res, 400, { error: "Check the coupon fields and try again." });
      }
      payload = {
        code,
        discount_type: body.discount_type,
        value,
        minimum_order: minOrder,
        active: body.active,
        starts_at: body.starts_at || null,
        ends_at: body.ends_at || null
      };
    } else {
      return sendJson(res, 400, { error: "Shipping settings are saved as a whole; use the settings form." });
    }
    if (!Object.keys(payload).length) return sendJson(res, 400, { error: "No editable fields were provided." });
    return respondWithSupabase(
      res,
      await supabaseRequest(config, `${table}?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: payload,
        prefer: "return=representation"
      }),
      200,
      true
    );
  }

  if (req.method === "DELETE") {
    if (resource !== "coupons") {
      return sendJson(res, 405, { error: "This record type cannot be deleted from the admin panel." });
    }
    if (!validId(id)) return sendJson(res, 400, { error: "A valid record ID is required." });
    return respondWithSupabase(
      res,
      await supabaseRequest(config, `${table}?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        prefer: "return=representation"
      }),
      200,
      true
    );
  }
};
