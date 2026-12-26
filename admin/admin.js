const state = {
  email: "",
  products: [],
  auditLogs: [],
  orders: [],
  returns: [],
  coupons: [],
  shipping: null,
  content: null,
  categories: [],
  storeConfig: null,
  newsletter: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let productImageItems = [];

function setNotice(element, message, success = false) {
  element.textContent = message;
  element.classList.toggle("success", success);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

async function loadResource(resource) {
  return request(`/api/admin/data?resource=${encodeURIComponent(resource)}`);
}

async function saveResource(resource, method, data, id = "") {
  const params = new URLSearchParams({ resource });
  if (id) params.set("id", id);
  return request(`/api/admin/data?${params}`, {
    method,
    body: JSON.stringify(data)
  });
}

async function saveProduct(data, id = "") {
  const path = id ? `/api/admin/products/${encodeURIComponent(id)}` : "/api/admin/products";
  return request(path, { method: id ? "PATCH" : "POST", body: JSON.stringify(data) });
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined && value !== null) node.textContent = value;
  return node;
}

function button(label, action, id, className = "button button-light") {
  const node = element("button", className, label);
  node.type = "button";
  node.dataset.action = action;
  node.dataset.id = id;
  return node;
}

function currency(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
    : "—";
}

function readableDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function renderEmpty(container, message) {
  container.replaceChildren(element("div", "empty-state", message));
}

function makeCard(title, metadata = []) {
  const card = element("article", "record-card");
  const heading = element("div", "record-heading");
  heading.append(element("strong", "", title));
  const details = element("div", "record-meta");
  metadata.filter(Boolean).forEach((value) => details.append(element("span", "", value)));
  card.append(heading, details);
  return { card, heading, details };
}

function makeSelect(options, selected, action, id, label) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  select.dataset.action = action;
  select.dataset.id = id;
  options.forEach(([value, name]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = name;
    option.selected = value === selected;
    select.append(option);
  });
  return select;
}

function renderMetrics() {
  const liveProducts = state.products.filter((product) => product.is_active);
  const allVariants = liveProducts.flatMap((product) => product.variants || []);
  const threshold = Number(state.shipping?.low_stock_threshold ?? 3);
  const lowStock = allVariants.filter((variant) => Number(variant.stock_qty ?? variant.stock) > 0 &&
    Number(variant.stock_qty ?? variant.stock) <= threshold).length;
  const metrics = [
    ["Live Products", liveProducts.length],
    [`Low Stock ≤ ${threshold}`, lowStock],
    ["Out of Stock", liveProducts.filter((product) => !(product.variants || []).some((variant) => Number(variant.stock_qty ?? variant.stock) > 0)).length],
    ["Pending Orders", state.orders.filter((order) => order.status === "pending").length]
  ];
  const container = $("#overviewMetrics");
  container.replaceChildren();
  metrics.forEach(([label, value]) => {
    const card = element("div", "metric-card");
    card.append(element("span", "", label), element("strong", "", String(value)));
    container.append(card);
  });
  renderSalesReport();
  const alertList = $("#lowStockAlerts");
  alertList.replaceChildren();
  const alerts = liveProducts.flatMap((product) => (product.variants || [])
    .filter((variant) => Number(variant.stock_qty ?? variant.stock) > 0 && Number(variant.stock_qty ?? variant.stock) <= threshold)
    .map((variant) => ({ product, variant })));
  if (!alerts.length) {
    renderEmpty(alertList, "No live sizes are at or below the low-stock threshold.");
  } else {
    alerts.forEach(({ product, variant }) => {
      const { card } = makeCard(product.name, [`${variant.size} · ${Number(variant.stock_qty ?? variant.stock)} left`, product.sku || ""]);
      alertList.append(card);
    });
  }
}

function renderSalesReport() {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const orders = state.orders.filter((order) => {
      const created = new Date(order.created_at);
      return !Number.isNaN(created.getTime()) &&
        created.getFullYear() === date.getFullYear() &&
        created.getMonth() === date.getMonth() &&
        created.getDate() === date.getDate();
    });
    const revenue = orders
      .filter((order) => ["confirmed", "packed", "shipped", "delivered"].includes(order.status))
      .reduce((total, order) => total + Number(order.subtotal || 0) - Number(order.discount_amount || 0) + Number(order.shipping_fee || 0), 0);
    return { label: date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }), orders: orders.length, revenue };
  });
  const maxRevenue = Math.max(...days.map((day) => day.revenue), 1);
  const container = $("#salesReport");
  container.replaceChildren();
  days.forEach((day) => {
    const row = element("div", "sales-row");
    const date = element("span", "sales-date", day.label);
    const bar = element("div", "sales-bar");
    const fill = document.createElement("span");
    fill.style.width = `${Math.round(day.revenue / maxRevenue * 100)}%`;
    bar.append(fill);
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", `${currency(day.revenue)} confirmed order value`);
    row.append(date, bar, element("span", "sales-orders", `${day.orders} orders`), element("strong", "sales-revenue", currency(day.revenue)));
    container.append(row);
  });
}

function renderProducts() {
  const container = $("#productList");
  container.replaceChildren();
  const query = $("#productSearch").value.trim().toLowerCase();
  const filtered = state.products.filter((product) =>
    [product.name, product.category, product.sku, product.legacy_id].some((value) => String(value || "").toLowerCase().includes(query))
  );
  if (!filtered.length) return renderEmpty(container, state.products.length ? "No products match this search." : "No products yet. Add a product above.");
  filtered.forEach((product) => {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const units = variants.reduce((sum, item) => sum + (Number(item.stock_qty ?? item.stock) || 0), 0);
    const { card, heading } = makeCard(product.name, [
      `${product.category} · ${currency(product.selling_price)}`,
      `${units} units across ${variants.length} size/color variants`,
      product.is_active ? "Live on storefront" : "Draft — not public",
      product.id
    ]);
    const actions = element("div", "record-actions");
    actions.append(
      button("Edit", "edit-product", product.id),
      button("Duplicate", "duplicate-product", product.id),
      button("Archive", "archive-product", product.id),
      button(product.is_active ? "Unpublish" : "Publish", "toggle-product", product.id)
    );
    heading.append(actions);
    if (variants.length) {
      const stockList = element("div", "variant-stock-list");
      variants.forEach((variant, index) => {
        const row = element("div", "variant-stock-row");
        const variantLabel = `${variant.size} · ${variant.color}${variant.sku ? ` · ${variant.sku}` : ""}`;
        row.append(element("span", "", variantLabel));
        const controls = element("div", "variant-stock-controls");
        const decrease = button("−", "decrease-stock", product.id);
        decrease.dataset.variantIndex = String(index);
        decrease.setAttribute("aria-label", `Decrease ${variantLabel} stock for ${product.name}`);
        const increase = button("+", "increase-stock", product.id);
        increase.dataset.variantIndex = String(index);
        increase.setAttribute("aria-label", `Increase ${variantLabel} stock for ${product.name}`);
        controls.append(decrease, element("span", "variant-stock-count", String(variant.stock_qty ?? variant.stock)), increase);
        row.append(controls);
        stockList.append(row);
      });
      card.append(stockList);
    }

    container.append(card);
  });
}

function renderCategories() {
  const container = $("#categoryList");
  container.replaceChildren();
  if (!state.categories.length) return renderEmpty(container, "No categories configured.");
  state.categories.forEach((category, index) => {
    const { card, heading } = makeCard(category.name, [
      category.slug,
      `Order ${Number(category.sort_order) + 1}`,
      category.is_active ? "Live on storefront" : "Draft — hidden"
    ]);
    if (category.image_url) {
      const image = element("img", "content-photo-preview");
      image.src = category.image_url;
      image.alt = `${category.name} category`;
      card.append(image);
    }
    const actions = element("div", "record-actions");
    actions.append(
      button("Edit", "edit-category", category.id),
      button("Move up", "move-category-up", category.id),
      button("Move down", "move-category-down", category.id),
      button(category.is_active ? "Set Draft" : "Publish", "toggle-category", category.id),
      button("Delete", "delete-category", category.id)
    );
    if (index === 0) actions.children[1].disabled = true;
    if (index === state.categories.length - 1) actions.children[2].disabled = true;
    heading.append(actions);
    container.append(card);
  });
}

function resetCategoryForm() {
  const form = $("#categoryForm");
  form.reset();
  form.elements.id.value = "";
  form.elements.sort_order.value = String(state.categories.length);
  form.elements.is_active.checked = true;
  $("#categoryFormTitle").textContent = "Add a category";
  $("#categorySubmitButton").textContent = "Add category";
  $("#cancelCategoryEdit").hidden = true;
  $("#categoryImagePreview").hidden = true;
}

function renderStoreConfig() {
  const config = state.storeConfig;
  if (!config) return;
  const form = $("#storeConfigForm");
  [
    "top_announcement_text",
    "top_announcement_speed",
    "bottom_announcement_text",
    "bottom_announcement_speed",
    "free_shipping_threshold",
    "flat_shipping_fee",
    "low_stock_threshold",
    "whatsapp_number",
    "whatsapp_group_url"
  ].forEach((name) => {
    form.elements[name].value = config[name] ?? "";
  });
  form.elements.top_announcement_active.checked = config.top_announcement_active;
  form.elements.bottom_announcement_active.checked = config.bottom_announcement_active;
}

function renderInventory() {
  const container = $("#inventoryList");
  container.replaceChildren();
  const stockedProducts = state.products.filter((product) => product.variants && product.variants.length);
  if (!stockedProducts.length) renderEmpty(container, "Add product sizes and stock to start inventory tracking.");
  stockedProducts.forEach((product) => {
    const { card, heading } = makeCard(product.name, [`${product.category} · ${product.is_active ? "Live" : "Draft"}`]);
    const matrix = element("div", "inventory-matrix");
    product.variants.forEach((variant) => {
      const row = element("label", "inventory-row");
      row.append(element("span", "", `${variant.size}${variant.sku ? ` · ${variant.sku}` : ""}`));
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.max = "100000";
      input.step = "1";
      input.value = String(variant.stock_qty ?? variant.stock ?? 0);
      input.dataset.stockSize = variant.size;
      input.dataset.stockSku = variant.sku || "";
      input.setAttribute("aria-label", `${product.name} ${variant.size} stock quantity`);
      row.append(input);
      matrix.append(row);
    });
    const actions = element("div", "record-actions");
    actions.append(button("Save All", "save-inventory", product.id, "button button-dark"));
    heading.append(actions);
    card.append(matrix);
    container.append(card);
  });

  const audit = $("#stockAuditList");
  audit.replaceChildren();
  if (!state.auditLogs.length) return renderEmpty(audit, "No stock adjustments recorded yet.");
  state.auditLogs.slice(0, 30).forEach((entry) => {
    const product = state.products.find((item) => item.id === entry.product_id);
    const variant = product && (product.variants || []).find((item) => item.id === entry.variant_id);
    const { card } = makeCard(product ? product.name : "Product", [
      `${variant ? variant.size : "Variant"} · ${Number(entry.delta) > 0 ? "+" : ""}${entry.delta} units`,
      entry.reason,
      readableDate(entry.created_at)
    ]);
    audit.append(card);
  });
}

function renderOrders() {
  const container = $("#orderList");
  container.replaceChildren();
  if (!state.orders.length) return renderEmpty(container, "No order requests yet. Website requests appear here automatically; record WhatsApp-only orders with the form above.");
  const statusOptions = [
    ["pending", "Pending · stock not deducted"],
    ["confirmed", "Confirmed · deduct stock"],
    ["packed", "Packed"],
    ["shipped", "Shipped"],
    ["delivered", "Delivered"],
    ["cancelled", "Cancelled"]
  ];
  state.orders.forEach((order) => {
    const itemText = (Array.isArray(order.items) ? order.items : [])
      .map((item) => `${item.product_name} · ${item.size || "size n/a"} × ${item.quantity}`)
      .join("; ");
    const { card, heading } = makeCard(order.order_number || order.id, [
      `${order.customer_name} · ${order.customer_phone}`,
      order.customer_email || "",
      order.delivery_address,
      itemText,
      `Subtotal ${currency(order.subtotal)} · Discount ${currency(order.discount_amount)} · Shipping ${currency(order.shipping_fee)}`,
      order.coupon_code ? `Coupon ${order.coupon_code}` : "",
      `Inventory ${order.inventory_committed ? "deducted" : "not yet deducted"}`,
      order.tracking_number ? `India Post tracking: ${order.tracking_number}` : "",
      `Created ${readableDate(order.created_at)}`,
      `Record ID: ${order.id}`
    ]);
    const actions = element("div", "record-actions");
    const availableStatuses = order.status === "pending"
      ? statusOptions.filter(([status]) => ["pending", "confirmed", "cancelled"].includes(status))
      : order.status === "confirmed"
        ? statusOptions.filter(([status]) => ["confirmed", "packed", "cancelled"].includes(status))
        : order.status === "packed"
          ? statusOptions.filter(([status]) => ["packed", "shipped", "cancelled"].includes(status))
          : order.status === "shipped"
            ? statusOptions.filter(([status]) => ["shipped", "delivered"].includes(status))
            : statusOptions.filter(([status]) => status === order.status);
    actions.append(makeSelect(availableStatuses, order.status, "order-status", order.id, "Order status"));
    actions.append(
      button("Copy WhatsApp summary", "copy-order-summary", order.id),
      button("Open WhatsApp", "open-order-whatsapp", order.id)
    );
    if (["shipped", "delivered"].includes(order.status)) {
      const trackingInput = document.createElement("input");
      trackingInput.type = "text";
      trackingInput.maxLength = 100;
      trackingInput.value = order.tracking_number || "";
      trackingInput.placeholder = "India Post tracking ID";
      trackingInput.setAttribute("aria-label", "India Post tracking ID");
      trackingInput.dataset.trackingInput = order.id;
      actions.append(trackingInput, button("Save tracking", "save-tracking", order.id));
    }
    heading.append(actions);
    container.append(card);
  });
}

function renderReturns() {
  const container = $("#returnList");
  container.replaceChildren();
  if (!state.returns.length) return renderEmpty(container, "No return or exchange requests recorded.");
  const statuses = ["requested", "approved", "rejected", "received", "refunded", "closed"].map((item) => [item, item]);
  state.returns.forEach((item) => {
    const { card, heading } = makeCard(`Request · ${item.status}`, [
      `Order ID: ${item.order_id}`,
      item.reason,
      `Created ${readableDate(item.created_at)}`
    ]);
    const actions = element("div", "record-actions");
    actions.append(makeSelect(statuses, item.status, "return-status", item.id, "Return request status"));
    heading.append(actions);
    container.append(card);
  });
}

function renderCoupons() {
  const container = $("#couponList");
  container.replaceChildren();
  if (!state.coupons.length) return renderEmpty(container, "No coupons created.");
  state.coupons.forEach((coupon) => {
    const reduction = coupon.discount_type === "percent" ? `${coupon.value}%` : currency(coupon.value);
    const { card, heading } = makeCard(coupon.code, [
      `${reduction} discount · minimum order ${currency(coupon.minimum_order)}`,
      coupon.active ? "Active" : "Inactive",
      coupon.ends_at ? `Ends ${readableDate(coupon.ends_at)}` : "No expiry date"
    ]);
    const actions = element("div", "record-actions");
    actions.append(button("Edit", "edit-coupon", coupon.id), button("Delete", "delete-coupon", coupon.id));
    heading.append(actions);
    container.append(card);
  });
}

function contentField(labelText, value, group, index, field, type = "text") {
  const label = element("label", "", labelText);
  const input = document.createElement("input");
  input.type = type;
  input.value = value || "";
  input.dataset.contentGroup = group;
  input.dataset.contentIndex = String(index);
  input.dataset.contentField = field;
  input.maxLength = field === "alt_text" ? 120 : 500;
  label.append(input);
  return label;
}

function contentToggle(labelText, checked, group, index, field) {
  const label = element("label", "checkbox-label", labelText);
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked !== false;
  input.dataset.contentGroup = group;
  input.dataset.contentIndex = String(index);
  input.dataset.contentField = field;
  label.prepend(input);
  return label;
}

function contentUpload(labelText, scope, index, field) {
  const label = element("label", "", labelText);
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.dataset.uploadScope = scope;
  input.dataset.contentIndex = String(index);
  input.dataset.contentField = field;
  label.append(input);
  return label;
}

function renderStorefrontContent() {
  const heroEditor = $("#heroSlideEditor");
  const footerEditor = $("#footerPhotoEditor");
  heroEditor.replaceChildren();
  footerEditor.replaceChildren();
  if (!state.content) {
    renderEmpty(heroEditor, "Storefront content could not be loaded.");
    renderEmpty(footerEditor, "Storefront content could not be loaded.");
    return;
  }

  state.content.hero_slides.forEach((slide, index) => {
    const card = element("article", "content-editor-card");
    const heading = element("div", "record-heading");
    heading.append(element("strong", "", `Banner ${index + 1}`));
    const actions = element("div", "record-actions");
    actions.append(
      button("Move up", "move-hero-up", String(index), "button button-light"),
      button("Move down", "move-hero-down", String(index), "button button-light")
    );
    if (index === 0) actions.children[0].disabled = true;
    if (index === state.content.hero_slides.length - 1) actions.children[1].disabled = true;
    heading.append(actions);
    const fields = element("div", "content-editor-fields");
    fields.append(
      contentField("Desktop banner image URL", slide.desktop_image, "hero_slides", index, "desktop_image", "url"),
      contentUpload("Upload desktop image", "hero", index, "desktop_image"),
      contentField("Phone banner image URL", slide.mobile_image, "hero_slides", index, "mobile_image", "url"),
      contentUpload("Upload phone image", "hero", index, "mobile_image")
    );
    const targetLabel = element("label", "", "Banner destination");
    const targetSelect = document.createElement("select");
    targetSelect.dataset.contentGroup = "hero_slides";
    targetSelect.dataset.contentIndex = String(index);
    targetSelect.dataset.contentField = "link_target";
    [["all-products", "All products"], ["new-collection", "New collection"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = value === slide.link_target;
      targetSelect.append(option);
    });
    targetLabel.append(targetSelect);
    fields.append(
      targetLabel,
      contentField("Button label", slide.cta_label, "hero_slides", index, "cta_label"),
      contentField("Size guide metadata", slide.size_guide, "hero_slides", index, "size_guide"),
      contentField("Quality guide metadata", slide.quality_guide, "hero_slides", index, "quality_guide"),
      contentToggle("Active", slide.active, "hero_slides", index, "active")
    );
    const previews = element("div", "content-editor-preview-grid");
    [slide.desktop_image, slide.mobile_image].forEach((url, previewIndex) => {
      const image = document.createElement("img");
      image.className = "content-photo-preview";
      image.src = url;
      image.alt = previewIndex ? `Banner ${index + 1} mobile preview` : `Banner ${index + 1} desktop preview`;
      previews.append(image);
    });
    card.append(heading, fields, previews);
    heroEditor.append(card);
  });

  state.content.footer_images.forEach((photo, index) => {
    const card = element("article", "content-editor-card");
    const heading = element("div", "record-heading");
    heading.append(element("strong", "", `Footer photo ${index + 1}`));
    const actions = element("div", "record-actions");
    actions.append(
      button("Move up", "move-footer-up", String(index), "button button-light"),
      button("Move down", "move-footer-down", String(index), "button button-light")
    );
    heading.append(actions);
    const fields = element("div", "content-editor-fields");
    fields.append(
      contentField("Photo URL", photo.image_url, "footer_images", index, "image_url", "url"),
      contentUpload("Replace photo", "footer", index, "image_url"),
      contentField("Accessible description", photo.alt_text, "footer_images", index, "alt_text"),
      contentToggle("Active", photo.active, "footer_images", index, "active")
    );
    const preview = document.createElement("img");
    preview.className = "content-photo-preview";
    preview.src = photo.image_url;
    preview.alt = photo.alt_text;
    card.append(heading, fields, preview);
    footerEditor.append(card);
  });
  $("#addHeroSlide").disabled = true;
}

function renderNewsletter() {
  if (!state.newsletter) return;
  const count = state.newsletter.active_subscribers;
  $("#newsletterSubscriberCount").textContent =
    `${count}${state.newsletter.subscriber_count_capped ? "+" : ""}`;
  $("#newsletterConfigNote").textContent = state.newsletter.brevo_configured
    ? "Brevo is configured. New signups are added to the mailing list; use Sync for existing signups."
    : "Campaign sending is disabled until BREVO_API_KEY, BREVO_NEWSLETTER_LIST_ID and a verified sender are set in Vercel.";
  $("#syncNewsletterSubscribers").disabled = !state.newsletter.brevo_configured;
  $("#campaignForm").querySelector('button[type="submit"]').disabled =
    !state.newsletter.brevo_configured || count === 0 || state.newsletter.subscriber_count_capped;
  const list = $("#newsletterCampaignList");
  list.replaceChildren();
  if (!state.newsletter.campaigns.length) {
    renderEmpty(list, "No campaigns have been sent.");
    return;
  }
  state.newsletter.campaigns.forEach((campaign) => {
    const { card } = makeCard(campaign.subject, [
      campaign.campaign_name,
      `${campaign.status} · ${campaign.recipient_count} recipients`,
      campaign.brevo_campaign_id ? `Brevo campaign ${campaign.brevo_campaign_id}` : "",
      campaign.error_message || "",
      readableDate(campaign.sent_at || campaign.created_at)
    ]);
    list.append(card);
  });
}

async function loadAll() {
  setNotice($("#dashboardNotice"), "Loading store data…");
  const [products, orders, returns, coupons, shipping, content, newsletter, categories, storeConfig] = await Promise.all([
    request("/api/admin/products"),
    request("/api/admin/orders"),
    loadResource("returns"),
    loadResource("coupons"),
    request("/api/admin/settings"),
    request("/api/admin/content"),
    request("/api/admin/newsletter"),
    request("/api/admin/categories"),
    request("/api/admin/store-config")
  ]);
  state.products = products.products;
  state.auditLogs = products.auditLogs || [];
  state.orders = orders;
  state.returns = returns;
  state.coupons = coupons;
  state.shipping = shipping;
  state.content = content;
  state.newsletter = newsletter;
  state.categories = categories;
  state.storeConfig = storeConfig;
  const categorySelect = $("#productForm").elements.category;
  const currentCategory = categorySelect.value;
  const categoryOptions = [new Option("Choose category", "")];
  categories.forEach((category) => categoryOptions.push(new Option(category.name, category.name)));
  if (currentCategory && !categories.some((category) => category.name === currentCategory)) {
    categoryOptions.push(new Option(`${currentCategory} (existing)`, currentCategory));
  }
  categorySelect.replaceChildren(...categoryOptions);
  renderMetrics();
  renderProducts();
  renderCategories();
  renderInventory();
  renderOrders();
  renderReturns();
  renderCoupons();
  renderStorefrontContent();
  renderStoreConfig();
  renderNewsletter();
  if (state.shipping) {
    $("#shippingForm").elements.kerala_fee.value = state.shipping.kerala_fee ?? "";
    $("#shippingForm").elements.rest_of_india_fee.value = state.shipping.rest_of_india_fee ?? "";
    $("#shippingForm").elements.dispatch_window.value = state.shipping.dispatch_window ?? "";
    $("#shippingForm").elements.kerala_delivery_window.value = state.shipping.kerala_delivery_window ?? "";
    $("#shippingForm").elements.rest_of_india_delivery_window.value = state.shipping.rest_of_india_delivery_window ?? "";
    $("#shippingForm").elements.carrier.value = state.shipping.carrier ?? "";
    $("#shippingForm").elements.free_shipping_threshold.value = state.shipping.free_shipping_threshold ?? 999;
    $("#shippingForm").elements.low_stock_threshold.value = state.shipping.low_stock_threshold ?? 3;
    $("#shippingForm").elements.whatsapp_number.value = state.shipping.whatsapp_number ?? "917025319976";
  } else {
    $("#shippingForm").reset();
  }
  $("#adminEmailsNote").textContent = `Signed in: ${state.email}. Admin write access is controlled by the Vercel ADMIN_EMAILS environment variable.`;
  setNotice($("#dashboardNotice"), "Store data loaded.", true);
}

function showLogin() {
  $("#loginPanel").hidden = false;
  $("#dashboard").hidden = true;
}

async function showDashboard(email) {
  state.email = email;
  $("#adminEmail").textContent = email;
  $("#loginPanel").hidden = true;
  $("#dashboard").hidden = false;
  try {
    await loadAll();
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  }
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function lines(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function parseVariants(value) {
  return lines(value).map((line) => {
    const [size, color, sku, stock, ...extra] = line.split(",").map((part) => part.trim());
    if (!size || !color || stock === undefined || extra.length) throw new Error("Variant format: size, color, SKU, stock (one variant per line).");
    const count = Number(stock);
    if (!Number.isInteger(count) || count < 0) throw new Error("Variant stock must be a whole number of zero or more.");
    return { size, color, sku, stock: count };
  });
}

function parseOrderItems(value) {
  return lines(value).map((line) => {
    const [product_id, product_name, size, color, sku, quantity, unit_price, ...extra] = line.split(",").map((part) => part.trim());
    const count = Number(quantity);
    const price = Number(unit_price);
    if (!product_id || !product_name || !size || !color || quantity === undefined || unit_price === undefined || extra.length ||
        !Number.isInteger(count) || count < 1 || !Number.isFinite(price) || price < 0) {
      throw new Error("Order item format: product UUID, product name, size, color, SKU, quantity, unit price.");
    }
    return { product_id, product_name, size, color, sku, quantity: count, unit_price: price };
  });
}

function imagePathForAdmin(path) {
  return path.startsWith("assets/") ? `../${path}` : path;
}

function syncProductImagePaths() {
  $("#productForm").elements.images.value = productImageItems
    .filter((image) => image.path)
    .map((image) => image.path)
    .join("\n");
  renderProductImagePreview();
}

function renderProductImagePreview() {
  const container = $("#productImagePreview");
  container.replaceChildren();
  productImageItems.forEach((image, index) => {
    const card = element("div", `product-image-card${index === 0 ? " is-primary" : ""}`);
    const preview = document.createElement("img");
    preview.src = image.previewUrl || imagePathForAdmin(image.path);
    preview.alt = `Product photo ${index + 1}${index === 0 ? ", primary" : ""}`;
    preview.loading = "lazy";
    card.append(preview);
    card.append(element("p", "", image.file ? `${image.file.name} · ready to upload` : index === 0 ? "Primary photo" : `Photo ${index + 1}`));
    const actions = element("div", "product-image-actions");
    const moveUp = button("←", "move-image-up", "");
    moveUp.disabled = index === 0;
    moveUp.dataset.imageIndex = String(index);
    moveUp.setAttribute("aria-label", `Move photo ${index + 1} earlier`);
    const moveDown = button("→", "move-image-down", "");
    moveDown.disabled = index === productImageItems.length - 1;
    moveDown.dataset.imageIndex = String(index);
    moveDown.setAttribute("aria-label", `Move photo ${index + 1} later`);
    const makePrimary = button("Primary", "make-image-primary", "");
    makePrimary.dataset.imageIndex = String(index);
    makePrimary.disabled = index === 0;
    const remove = button("Remove", "remove-image", "");
    remove.dataset.imageIndex = String(index);
    actions.append(makePrimary, moveUp, moveDown, remove);
    card.append(actions);
    container.append(card);
  });
}

function clearPendingProductImages() {
  productImageItems.forEach((image) => {
    if (image.previewUrl) URL.revokeObjectURL(image.previewUrl);
  });
  productImageItems = productImageItems.filter((image) => !image.file);
}

async function decodeProductImage(file) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close()
    };
  }
  const previewUrl = URL.createObjectURL(file);
  const image = new Image();
  image.src = previewUrl;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    throw error;
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    release: () => URL.revokeObjectURL(previewUrl)
  };
}

async function compressProductImage(file) {
  const decoded = await decodeProductImage(file);
  try {
    const scale = Math.min(1, 1800 / Math.max(decoded.width, decoded.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the image.");
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.76, 0.66, 0.58]) {
      let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob) throw new Error("This browser could not compress the image.");
      if (blob.type !== "image/webp") {
        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (!blob || blob.type !== "image/jpeg") throw new Error("This browser could not compress the image.");
      }
      if (blob.size <= 1500000) return blob;
    }
    throw new Error("This photo is still too large after compression. Choose a smaller image.");
  } finally {
    decoded.release();
  }
}

function setProductForm(product) {
  const form = $("#productForm");
  clearPendingProductImages();
  form.elements.id.value = product.id || "";
  form.elements.legacy_id.value = product.legacy_id || "";
  form.elements.collection.value = product.collection || "all-products";
  form.elements.name.value = product.name || "";
  const categorySelect = form.elements.category;
  if (product.category && !Array.from(categorySelect.options).some((option) => option.value === product.category)) {
    categorySelect.add(new Option(`${product.category} (existing)`, product.category));
  }
  form.elements.category.value = product.category || "";
  form.elements.slug.value = product.slug || "";
  form.elements.color.value = product.color || "Black";
  form.elements.fit.value = product.fit || "regular";
  form.elements.sku.value = product.sku || "";
  form.elements.mrp.value = product.mrp ?? product.compare_at_price ?? "";
  form.elements.selling_price.value = product.selling_price ?? product.price ?? "";
  form.elements.fabric_gsm.value = product.fabric_gsm ?? "";
  form.elements.sort_order.value = product.sort_order ?? 0;
  form.elements.is_featured.checked = product.is_featured === true;
  form.elements.description.value = product.description ?? product.details ?? "";
  form.elements.size_chart.value = product.size_chart || "";
  form.elements.wash_care.value = product.wash_care || "";
  form.elements.shipping_info.value = product.shipping_info || "";
  form.elements.active.checked = product.is_active === true;
  const imageRecords = Array.isArray(product.image_records) ? product.image_records : [];
  productImageItems = imageRecords.length
    ? imageRecords.map((image) => ({ path: image.image_url, recordId: image.id }))
    : (Array.isArray(product.images) ? product.images : []).map((path) => ({ path }));
  syncProductImagePaths();
  $("#uploadProductImages").disabled = true;
  form.elements.variants.value = (product.variants || [])
    .map((item) => [item.size, item.color, item.sku || "", item.stock].join(", "))
    .join("\n");
  $("#productFormTitle").textContent = product.id ? "Edit product" : "Add product";
  $("#cancelProductEdit").hidden = !product.id;
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetProductForm() {
  clearPendingProductImages();
  productImageItems = [];
  $("#productForm").reset();
  $("#productForm").elements.id.value = "";
  $("#productForm").elements.active.checked = false;
  $("#productImageFiles").value = "";
  syncProductImagePaths();
  $("#uploadProductImages").disabled = true;
  $("#productFormTitle").textContent = "Add product";
  $("#cancelProductEdit").hidden = true;
}

function setCouponForm(coupon) {
  const form = $("#couponForm");
  form.elements.id.value = coupon.id || "";
  form.elements.code.value = coupon.code || "";
  form.elements.discount_type.value = coupon.discount_type || "percent";
  form.elements.value.value = coupon.value ?? "";
  form.elements.minimum_order.value = coupon.minimum_order ?? 0;
  form.elements.active.checked = coupon.active !== false;
  form.elements.starts_at.value = coupon.starts_at ? new Date(coupon.starts_at).toISOString().slice(0, 16) : "";
  form.elements.ends_at.value = coupon.ends_at ? new Date(coupon.ends_at).toISOString().slice(0, 16) : "";
  $("#couponFormTitle").textContent = coupon.id ? "Edit coupon" : "Add coupon";
  $("#cancelCouponEdit").hidden = !coupon.id;
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetCouponForm() {
  $("#couponForm").reset();
  $("#couponForm").elements.id.value = "";
  $("#couponFormTitle").textContent = "Add coupon";
  $("#cancelCouponEdit").hidden = true;
}

function submitWithNotice(form, callback) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $('button[type="submit"]', form);
    button.disabled = true;
    setNotice($("#dashboardNotice"), "");
    try {
      await callback(formValues(form));
      setNotice($("#dashboardNotice"), "Changes saved.", true);
      await loadAll();
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    } finally {
      button.disabled = false;
    }
  });
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  setNotice($("#loginNotice"), "");
  const values = formValues(form);
  try {
    const session = await request("/api/admin/auth", {
      method: "POST",
      body: JSON.stringify({ email: values.email, password: values.password })
    });
    form.reset();
    await showDashboard(session.email);
  } catch (error) {
    setNotice($("#loginNotice"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

$("#signOutButton").addEventListener("click", async () => {
  try {
    await request("/api/admin/auth", { method: "DELETE" });
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  }
  showLogin();
});

$$(".tab").forEach((tab) => tab.addEventListener("click", () => {
  $$(".tab").forEach((item) => item.classList.toggle("active", item === tab));
  $$(".admin-section").forEach((section) => section.classList.toggle("active", section.id === `section-${tab.dataset.section}`));
}));

$$("[data-refresh]").forEach((button) => button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    await loadAll();
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    button.disabled = false;
  }
}));

submitWithNotice($("#productForm"), async (values) => {
  if (productImageItems.some((image) => image.file)) {
    throw new Error("Upload or remove the selected product photos before saving.");
  }
  if (productImageItems.length > 8) throw new Error("A product can have up to 8 photos.");
  const id = values.id;
  const payload = {
    legacy_id: values.legacy_id,
    collection: values.collection,
    name: values.name,
    category: values.category,
    category_id: state.categories.find((category) => category.name.toLowerCase() === values.category.trim().toLowerCase())?.id || "",
    slug: values.slug,
    color: values.color,
    fit: values.fit,
    sku: values.sku,
    mrp: Number(values.mrp),
    selling_price: Number(values.selling_price),
    fabric_gsm: values.fabric_gsm === "" ? null : Number(values.fabric_gsm),
    sort_order: Number(values.sort_order || 0),
    is_featured: $("#productForm").elements.is_featured.checked,
    description: values.description,
    size_chart: values.size_chart,
    wash_care: values.wash_care,
    shipping_info: values.shipping_info,
    is_active: $("#productForm").elements.active.checked,
    images: productImageItems.map((image) => image.path),
    variants: parseVariants(values.variants)
  };
  await saveProduct(payload, id);
  resetProductForm();
});

$("#cancelProductEdit").addEventListener("click", resetProductForm);
$("#quickAddProduct").addEventListener("click", () => {
  resetProductForm();
  $("#productForm").scrollIntoView({ behavior: "smooth", block: "start" });
  $("#productForm").elements.name.focus();
});
$("#productSearch").addEventListener("input", renderProducts);

$("#categoryForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  const values = formValues(form);
  const id = values.id;
  submitButton.disabled = true;
  try {
    await request(id ? `/api/admin/categories?id=${encodeURIComponent(id)}` : "/api/admin/categories", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify({
        name: values.name,
        slug: values.slug,
        image_url: values.image_url,
        sort_order: Number(values.sort_order),
        is_active: form.elements.is_active.checked
      })
    });
    resetCategoryForm();
    await loadAll();
    setNotice($("#dashboardNotice"), `Category ${id ? "updated" : "added"} and synced to the storefront.`, true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

$("#cancelCategoryEdit").addEventListener("click", resetCategoryForm);

$("#categoryImageFile").addEventListener("change", async (event) => {
  const input = event.currentTarget;
  const file = input.files && input.files[0];
  if (!file) return;
  input.value = "";
  if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
    setNotice($("#dashboardNotice"), "Choose an image under 20 MB.");
    return;
  }
  input.disabled = true;
  try {
    const compressed = await compressProductImage(file);
    const signed = await request("/api/admin/upload", {
      method: "POST",
      body: JSON.stringify({ content_type: compressed.type, scope: "category" })
    });
    const upload = await fetch(signed.upload_url, {
      method: "PUT",
      headers: { "Content-Type": compressed.type },
      body: compressed
    });
    if (!upload.ok) throw new Error("Category image upload failed. Check Supabase Storage and try again.");
    $("#categoryForm").elements.image_url.value = signed.public_url;
    const preview = $("#categoryImagePreview");
    preview.src = signed.public_url;
    preview.hidden = false;
    setNotice($("#dashboardNotice"), "Category image uploaded.", true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    input.disabled = false;
  }
});

$("#storeConfigForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const values = formValues(form);
  button.disabled = true;
  try {
    state.storeConfig = await request(`/api/admin/store-config?sync=${Date.now()}`, {
      method: "PUT",
      body: JSON.stringify({
        top_announcement_text: values.top_announcement_text,
        top_announcement_speed: Number(values.top_announcement_speed),
        top_announcement_active: form.elements.top_announcement_active.checked,
        bottom_announcement_text: values.bottom_announcement_text,
        bottom_announcement_speed: Number(values.bottom_announcement_speed),
        bottom_announcement_active: form.elements.bottom_announcement_active.checked,
        free_shipping_threshold: Number(values.free_shipping_threshold),
        flat_shipping_fee: Number(values.flat_shipping_fee),
        low_stock_threshold: Number(values.low_stock_threshold),
        whatsapp_number: values.whatsapp_number,
        whatsapp_group_url: values.whatsapp_group_url
      })
    });
    const syncResponse = await fetch(`/api/store/bootstrap?sync=${Date.now()}`, {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!syncResponse.ok) throw new Error("Settings saved, but storefront sync could not be verified.");
    setNotice($("#dashboardNotice"), "Settings saved and synced to the storefront now.", true);
    renderStoreConfig();
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    button.disabled = false;
  }
});

$("#productImageFiles").addEventListener("change", (event) => {
  const files = [...event.currentTarget.files];
  const remaining = 8 - productImageItems.length;
  event.currentTarget.value = "";
  if (files.length > remaining) {
    setNotice($("#dashboardNotice"), `You can add up to ${Math.max(0, remaining)} more photo(s).`);
    return;
  }
  const invalidFile = files.find((file) =>
    !file.type.startsWith("image/") || file.size > 20 * 1024 * 1024
  );
  if (invalidFile) {
    setNotice($("#dashboardNotice"), "Choose image photos under 20 MB each. The browser will convert supported formats to JPEG.");
    return;
  }
  files.forEach((file) => productImageItems.push({
    path: "",
    file,
    previewUrl: URL.createObjectURL(file)
  }));
  $("#uploadProductImages").disabled = !productImageItems.some((image) => image.file);
  setNotice($("#dashboardNotice"), "");
  renderProductImagePreview();
});

$("#productForm").elements.images.addEventListener("input", (event) => {
  const pending = productImageItems.filter((image) => image.file);
  productImageItems = [
    ...lines(event.currentTarget.value).map((path) => ({ path })),
    ...pending
  ];
  renderProductImagePreview();
});

$("#productImagePreview").addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const index = Number(target.dataset.imageIndex);
  if (!Number.isInteger(index) || !productImageItems[index]) return;
  if (target.dataset.action === "remove-image") {
    const image = productImageItems[index];
    const productId = $("#productForm").elements.id.value;
    if (image.recordId && productId) {
      target.disabled = true;
      try {
        const result = await request(`/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(image.recordId)}`, {
          method: "DELETE"
        });
        if (result.warning) setNotice($("#dashboardNotice"), result.warning);
      } catch (error) {
        setNotice($("#dashboardNotice"), error.message);
        target.disabled = false;
        return;
      }
    }
    const [removed] = productImageItems.splice(index, 1);
    if (removed.recordId) {
      const product = state.products.find((item) => item.id === productId);
      if (product) {
        product.image_records = product.image_records.filter((record) => record.id !== removed.recordId);
        product.images = product.image_records.map((record) => record.image_url);
      }
    }
    if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  } else if (target.dataset.action === "move-image-up" && index > 0) {
    [productImageItems[index - 1], productImageItems[index]] = [productImageItems[index], productImageItems[index - 1]];
  } else if (target.dataset.action === "move-image-down" && index < productImageItems.length - 1) {
    [productImageItems[index + 1], productImageItems[index]] = [productImageItems[index], productImageItems[index + 1]];
  } else if (target.dataset.action === "make-image-primary" && index > 0) {
    const [image] = productImageItems.splice(index, 1);
    productImageItems.unshift(image);
  } else {
    return;
  }
  syncProductImagePaths();
  $("#uploadProductImages").disabled = !productImageItems.some((image) => image.file);
});

$("#uploadProductImages").addEventListener("click", async (event) => {
  const uploadButton = event.currentTarget;
  const selectedImages = productImageItems.filter((image) => image.file);
  if (!selectedImages.length) return;
  uploadButton.disabled = true;
  try {
    for (let index = 0; index < selectedImages.length; index += 1) {
      const image = selectedImages[index];
      setNotice($("#dashboardNotice"), `Compressing and uploading photo ${index + 1} of ${selectedImages.length}…`);
      const compressed = await compressProductImage(image.file);
      const signed = await request("/api/admin/upload", {
        method: "POST",
        body: JSON.stringify({ content_type: compressed.type })
      });
      const uploadResponse = await fetch(signed.upload_url, {
        method: "PUT",
        headers: { "Content-Type": compressed.type },
        body: compressed
      });
      if (!uploadResponse.ok) {
        throw new Error("Photo upload failed. Check the Supabase Storage bucket and try again.");
      }
      image.path = signed.public_url;
      image.file = null;
      URL.revokeObjectURL(image.previewUrl);
      image.previewUrl = "";
      syncProductImagePaths();
    }
    setNotice($("#dashboardNotice"), "Product photos uploaded. Save the product to publish the photo list.", true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    uploadButton.disabled = !productImageItems.some((image) => image.file);
  }
});

submitWithNotice($("#orderForm"), async (values) => {
  await saveResource("orders", "POST", {
    customer_name: values.customer_name,
    customer_phone: values.customer_phone,
    customer_email: values.customer_email,
    delivery_address: values.delivery_address,
    shipping_fee: Number(values.shipping_fee),
    items: parseOrderItems(values.items),
    notes: values.notes
  });
  $("#orderForm").reset();
});

submitWithNotice($("#returnForm"), async (values) => {
  await saveResource("returns", "POST", { order_id: values.order_id.trim(), reason: values.reason });
  $("#returnForm").reset();
});

submitWithNotice($("#couponForm"), async (values) => {
  const id = values.id;
  const payload = {
    code: values.code,
    discount_type: values.discount_type,
    value: Number(values.value),
    minimum_order: Number(values.minimum_order || 0),
    active: $("#couponForm").elements.active.checked,
    starts_at: values.starts_at ? new Date(values.starts_at).toISOString() : null,
    ends_at: values.ends_at ? new Date(values.ends_at).toISOString() : null
  };
  await saveResource("coupons", id ? "PATCH" : "POST", payload, id);
  resetCouponForm();
});

$("#cancelCouponEdit").addEventListener("click", resetCouponForm);

$("#addHeroSlide").addEventListener("click", () => {
  if (!state.content || state.content.hero_slides.length >= 8) return;
  state.content.hero_slides.push({
    desktop_image: "assets/hero-1-desktop.jpg",
    mobile_image: "assets/hero-1-mobile-optimized.jpg",
    link_target: "all-products",
    cta_label: "SHOP NOW"
  });
  renderStorefrontContent();
});

$("#heroSlideEditor").addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || !state.content) return;
  const index = Number(target.dataset.id);
  const slides = state.content.hero_slides;
  if (!Number.isInteger(index) || !slides[index]) return;
  if (target.dataset.action === "remove-hero" && slides.length > 1) {
    slides.splice(index, 1);
  } else if (target.dataset.action === "move-hero-up" && index > 0) {
    [slides[index - 1], slides[index]] = [slides[index], slides[index - 1]];
  } else if (target.dataset.action === "move-hero-down" && index < slides.length - 1) {
    [slides[index + 1], slides[index]] = [slides[index], slides[index + 1]];
  } else {
    return;
  }
  renderStorefrontContent();
});

$("#footerPhotoEditor").addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || !state.content) return;
  const index = Number(target.dataset.id);
  const photos = state.content.footer_images;
  if (!Number.isInteger(index) || !photos[index]) return;
  if (target.dataset.action === "move-footer-up" && index > 0) {
    [photos[index - 1], photos[index]] = [photos[index], photos[index - 1]];
  } else if (target.dataset.action === "move-footer-down" && index < photos.length - 1) {
    [photos[index + 1], photos[index]] = [photos[index], photos[index + 1]];
  } else {
    return;
  }
  renderStorefrontContent();
});

$("#contentForm").addEventListener("input", (event) => {
  const input = event.target;
  const group = input.dataset.contentGroup;
  if (!group || !state.content) return;
  const index = Number(input.dataset.contentIndex);
  const item = state.content[group] && state.content[group][index];
  if (item && input.dataset.contentField in item) {
    item[input.dataset.contentField] = input.value;
    if (group === "hero_slides" && ["desktop_image", "mobile_image"].includes(input.dataset.contentField)) {
      const previews = input.closest(".content-editor-card").querySelectorAll(".content-editor-preview-grid img");
      previews[input.dataset.contentField === "mobile_image" ? 1 : 0].src = input.value;
    } else if (group === "footer_images" && input.dataset.contentField === "image_url") {
      input.closest(".content-editor-card").querySelector(".content-photo-preview").src = input.value;
    }
  }
});

$("#contentForm").addEventListener("change", async (event) => {
  const input = event.target;
  const group = input.dataset.contentGroup;
  if (input.type === "checkbox" && group && state.content) {
    const item = state.content[group] && state.content[group][Number(input.dataset.contentIndex)];
    if (item && input.dataset.contentField in item) item[input.dataset.contentField] = input.checked;
    return;
  }
  if (!input.matches("[data-upload-scope]") || !state.content) return;
  const file = input.files && input.files[0];
  if (!file) return;
  input.value = "";
  if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
    setNotice($("#dashboardNotice"), "Choose a JPEG, PNG, or WebP image under 20 MB.");
    return;
  }
  const scope = input.dataset.uploadScope;
  const field = input.dataset.contentField;
  const index = Number(input.dataset.contentIndex);
  input.disabled = true;
  try {
    setNotice($("#dashboardNotice"), "Compressing and uploading storefront image…");
    const compressed = await compressProductImage(file);
    const signed = await request("/api/admin/upload", {
      method: "POST",
      body: JSON.stringify({ content_type: compressed.type, scope })
    });
    const uploadResponse = await fetch(signed.upload_url, {
      method: "PUT",
      headers: { "Content-Type": compressed.type },
      body: compressed
    });
    if (!uploadResponse.ok) throw new Error("Image upload failed. Check Supabase Storage and try again.");
    const item = state.content[scope === "hero" ? "hero_slides" : "footer_images"][index];
    if (!item) throw new Error("The image slot changed. Refresh and try again.");
    item[field] = signed.public_url;
    renderStorefrontContent();
    setNotice($("#dashboardNotice"), "Image uploaded. Save storefront content to publish it.", true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    input.disabled = false;
  }
});

$("#contentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    state.content = await request("/api/admin/content", {
      method: "PATCH",
      body: JSON.stringify(state.content)
    });
    const syncResponse = await fetch(`/api/store/bootstrap?sync=${Date.now()}`, { cache: "no-store" });
    if (!syncResponse.ok) throw new Error("Storefront content saved, but sync could not be verified.");
    renderStorefrontContent();
    setNotice($("#dashboardNotice"), "Homepage banners and footer photos saved and synced now.", true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

$("#syncNewsletterSubscribers").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await request("/api/admin/newsletter", {
      method: "POST",
      body: JSON.stringify({ action: "sync" })
    });
    setNotice($("#dashboardNotice"), `${result.synced} existing subscriber(s) synced to Brevo.`, true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    button.disabled = false;
  }
});

$("#refreshNewsletter").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    state.newsletter = await request("/api/admin/newsletter");
    renderNewsletter();
    setNotice($("#dashboardNotice"), "Newsletter data refreshed.", true);
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    button.disabled = false;
  }
});

$("#campaignForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.newsletter || !state.newsletter.active_subscribers) {
    setNotice($("#dashboardNotice"), "There are no active subscribers to receive this campaign.");
    return;
  }
  const form = event.currentTarget;
  const values = formValues(form);
  const confirmed = window.confirm(
    `Send “${values.subject}” to ${state.newsletter.active_subscribers}${state.newsletter.subscriber_count_capped ? "+" : ""} active subscribers through Brevo?`
  );
  if (!confirmed) return;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await request("/api/admin/newsletter", {
      method: "POST",
      body: JSON.stringify(values)
    });
    form.reset();
    setNotice($("#dashboardNotice"), `${result.message} Recipient count: ${result.recipient_count}.`, true);
    try {
      state.newsletter = await request("/api/admin/newsletter");
      renderNewsletter();
    } catch (error) {
      setNotice($("#dashboardNotice"), "Brevo accepted the campaign, but campaign history could not be refreshed.");
    }
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

submitWithNotice($("#shippingForm"), async (values) => {
  await request("/api/admin/settings", {
    method: "PATCH",
    body: JSON.stringify({
    value: {
      kerala_fee: Number(values.kerala_fee),
      rest_of_india_fee: Number(values.rest_of_india_fee),
      free_shipping_threshold: Number(values.free_shipping_threshold),
      low_stock_threshold: Number(values.low_stock_threshold),
      whatsapp_number: values.whatsapp_number,
      dispatch_window: values.dispatch_window,
      kerala_delivery_window: values.kerala_delivery_window,
      rest_of_india_delivery_window: values.rest_of_india_delivery_window,
      carrier: values.carrier
    }
    })
  });
});

function makeOrderSummary(order) {
  const items = (Array.isArray(order.items) ? order.items : [])
    .map((item) => `${item.product_name} · ${item.color || ""} / ${item.size} × ${item.quantity} — ${currency(Number(item.unit_price) * Number(item.quantity))}`);
  const shipping = Number(order.shipping_fee) === 0 ? "FREE SHIPPING" : currency(order.shipping_fee);
  return [
    `Hello ${order.customer_name || ""},`,
    `Pose Clothing order ${order.order_number || order.id} · ${order.status}.`,
    "",
    ...items,
    "",
    `Items: ${currency(order.subtotal)}`,
    `Shipping: ${shipping}`,
    `Total: ${currency(Number(order.subtotal) - Number(order.discount_amount || 0) + Number(order.shipping_fee || 0))}`,
    `Address: ${order.delivery_address || ""}`
  ].join("\n");
}

async function handleRecordAction(event) {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, id } = target.dataset;
  if (action === "edit-category") {
    const category = state.categories.find((item) => item.id === id);
    if (!category) return;
    const form = $("#categoryForm");
    form.elements.id.value = category.id;
    form.elements.name.value = category.name;
    form.elements.slug.value = category.slug;
    form.elements.image_url.value = category.image_url || "";
    form.elements.sort_order.value = String(category.sort_order ?? 0);
    form.elements.is_active.checked = category.is_active !== false;
    $("#categoryFormTitle").textContent = `Edit category: ${category.name}`;
    $("#categorySubmitButton").textContent = "Save category";
    $("#cancelCategoryEdit").hidden = false;
    const preview = $("#categoryImagePreview");
    preview.src = category.image_url || "";
    preview.hidden = !category.image_url;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    form.elements.name.focus();
    return;
  }
  if (action.startsWith("move-category-") || action === "toggle-category" || action === "delete-category") {
    const category = state.categories.find((item) => item.id === id);
    if (!category) return;
    try {
      if (action === "toggle-category") {
        await request(`/api/admin/categories?id=${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: !category.is_active })
        });
      } else if (action === "delete-category") {
        if (!window.confirm(`Delete category “${category.name}”?`)) return;
        await request(`/api/admin/categories?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      } else {
        const index = state.categories.findIndex((item) => item.id === id);
        const destination = index + (action === "move-category-up" ? -1 : 1);
        if (destination < 0 || destination >= state.categories.length) return;
        const reordered = [...state.categories];
        const [moved] = reordered.splice(index, 1);
        reordered.splice(destination, 0, moved);
        for (const [sortOrder, item] of reordered.entries()) {
          await request(`/api/admin/categories?id=${encodeURIComponent(item.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ sort_order: sortOrder })
          });
        }
      }
      await loadAll();
      setNotice($("#dashboardNotice"), "Category changes synced to the storefront.", true);
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    }
    return;
  }
  if (action === "save-inventory") {
    const product = state.products.find((item) => item.id === id);
    const card = target.closest(".record-card");
    const updates = $$("[data-stock-size]", card).map((input) => ({
      size: input.dataset.stockSize,
      sku: input.dataset.stockSku,
      stock_qty: Number(input.value)
    }));
    if (!product || !updates.length || updates.some((item) => !Number.isInteger(item.stock_qty) || item.stock_qty < 0 || item.stock_qty > 100000)) {
      setNotice($("#dashboardNotice"), "Enter a whole-number stock value from 0 to 100000 for each size.");
      return;
    }
    target.disabled = true;
    try {
      await request(`/api/admin/products/${encodeURIComponent(id)}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ updates })
      });
      await loadAll();
      setNotice($("#dashboardNotice"), `${product.name} inventory saved.`, true);
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    } finally {
      target.disabled = false;
    }
    return;
  }
  if (action === "copy-order-summary" || action === "open-order-whatsapp") {
    const order = state.orders.find((item) => item.id === id);
    if (!order) return;
    const summary = makeOrderSummary(order);
    if (action === "copy-order-summary") {
      try {
        await navigator.clipboard.writeText(summary);
        setNotice($("#dashboardNotice"), "Order summary copied.", true);
      } catch (error) {
        setNotice($("#dashboardNotice"), "Clipboard access was denied. Select and copy the order details manually.");
      }
    } else {
      let number = String(order.customer_phone || "").replace(/\D/g, "");
      if (number.length === 10) number = `91${number}`;
      if (number.length < 8 || number.length > 15) {
        setNotice($("#dashboardNotice"), "The saved customer number is invalid; copy the summary and open WhatsApp manually.");
        return;
      }
      const url = `https://wa.me/${number}?text=${encodeURIComponent(summary)}`;
      window.open(url, "_blank", "noopener");
    }
    return;
  }
  if (action === "edit-product") {
    const product = state.products.find((item) => item.id === id);
    if (product) setProductForm(product);
    return;
  }
  if (action === "duplicate-product") {
    const product = state.products.find((item) => item.id === id);
    if (product) {
      setProductForm({
        ...product,
        id: "",
        legacy_id: "",
        slug: "",
        name: `${product.name} COPY`,
        is_active: false,
        is_featured: false,
        variants: (product.variants || []).map((variant) => ({ ...variant, stock: 0, stock_qty: 0 }))
      });
    }
    return;
  }
  if (action === "archive-product") {
    if (!window.confirm("Archive this product? It will be hidden from the storefront.")) return;
    try {
      await request(`/api/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" });
      await loadAll();
      setNotice($("#dashboardNotice"), "Product archived.", true);
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    }
    return;
  }
  if (action === "edit-coupon") {
    const coupon = state.coupons.find((item) => item.id === id);
    if (coupon) setCouponForm(coupon);
    return;
  }
  if (action === "toggle-product") {
    const product = state.products.find((item) => item.id === id);
    if (!product) return;
    try {
      await saveProduct({ is_active: !product.is_active }, id);
      await loadAll();
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    }
    return;
  }
  if (action === "increase-stock" || action === "decrease-stock") {
    const product = state.products.find((item) => item.id === id);
    const variantIndex = Number(target.dataset.variantIndex);
    const variant = product && product.variants && product.variants[variantIndex];
    if (!variant) return;
    target.disabled = true;
    try {
      await request(`/api/admin/products/${encodeURIComponent(id)}/stock`, {
        method: "PATCH",
        body: JSON.stringify({
        delta: action === "increase-stock" ? 1 : -1,
        size: variant.size,
        sku: variant.sku || ""
        })
      });
      await loadAll();
      setNotice($("#dashboardNotice"), `${product.name} · ${variant.size} stock updated.`, true);
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    } finally {
      target.disabled = false;
    }
    return;
  }
  if (action === "save-tracking") {
    const card = target.closest(".record-card");
    const input = card && $("[data-tracking-input]", card);
    if (!input || input.dataset.trackingInput !== id) return;
    try {
      await request("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ id, tracking_number: input.value.trim() })
      });
      await loadAll();
      setNotice($("#dashboardNotice"), "Tracking ID saved. Share it with the customer on WhatsApp or email.", true);
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    }
    return;
  }
  if (action === "delete-coupon") {
    if (!window.confirm("Delete this record? This cannot be undone.")) return;
    try {
      await saveResource("coupons", "DELETE", {}, id);
      await loadAll();
    } catch (error) {
      setNotice($("#dashboardNotice"), error.message);
    }
  }
}

["#productList", "#inventoryList", "#orderList", "#returnList", "#couponList", "#categoryList"].forEach((selector) => {
  $(selector).addEventListener("click", handleRecordAction);
});

$("#orderList").addEventListener("change", async (event) => {
  const target = event.target;
  if (!target.matches("[data-action='order-status']")) return;
  try {
    await request("/api/admin/orders", {
      method: "PATCH",
      body: JSON.stringify({ id: target.dataset.id, status: target.value })
    });
    await loadAll();
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  }
});

$("#returnList").addEventListener("change", async (event) => {
  const target = event.target;
  if (!target.matches("[data-action='return-status']")) return;
  try {
    await saveResource("returns", "PATCH", { status: target.value }, target.dataset.id);
    await loadAll();
  } catch (error) {
    setNotice($("#dashboardNotice"), error.message);
  }
});

async function restoreSession() {
  try {
    const session = await request("/api/admin/auth");
    await showDashboard(session.email);
  } catch (error) {
    showLogin();
    if (!["Please sign in.", "Please sign in again."].includes(error.message)) {
      setNotice($("#loginNotice"), error.message);
    }
  }
}

restoreSession();
