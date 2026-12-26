// ==========================================
// POSE CLOTHING — STOREFRONT & WHATSAPP ORDER LOGIC
// ==========================================

const WHATSAPP_NUMBER = "917025319976";
const STANDARD_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL", "Free Size"];

const PRODUCTS = [];

function normalizeProductName(name) {
  return typeof name === "string" ? name.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

function cartProductId(item) {
  return item.product_id || item.databaseId || "";
}

function cartProductReference(item) {
  return cartProductId(item) || item.legacy_id || item.id || "";
}

function isDatabaseProductId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function findProductForCartItem(item) {
  const references = [item.product_id, item.databaseId, item.legacy_id, item.id]
    .filter((value) => typeof value === "string" && value);
  const byId = PRODUCTS.find((product) => references.includes(product.id) || references.includes(product.databaseId));
  if (byId) return byId;

  const normalizedName = normalizeProductName(item.title || item.name);
  if (!normalizedName) return null;
  const matches = PRODUCTS.filter((product) => normalizeProductName(product.title) === normalizedName);
  return matches.length === 1 ? matches[0] : null;
}

let managedCatalogReady = Promise.resolve();
let managedCatalogRefreshPromise = null;

async function loadManagedProducts() {
  if (window.location.protocol === "file:") return;
  try {
    const response = await fetch("/api/store/bootstrap", { cache: "no-store", headers: { Accept: "application/json" } });
    if (!response.ok) {
      throw new Error(`Catalogue request failed (${response.status}).`);
    }
    const catalogue = await response.json();
    if (!catalogue || !Array.isArray(catalogue.products) || !Array.isArray(catalogue.managedLegacyIds) ||
        !Array.isArray(catalogue.categories) || !catalogue.config) {
      throw new TypeError("The managed catalogue response is invalid.");
    }

    PRODUCTS.splice(0, PRODUCTS.length, ...catalogue.products);
    state.storeCategories = catalogue.categories;
    state.storeConfig = catalogue.config;
    state.cart = state.cart.map((item) => {
      const product = findProductForCartItem(item);
      if (!product) return null;
      const variant = getProductVariant(product, item.size);
      if (!variant) return null;
      return {
        ...item,
        id: product.id,
        product_id: product.databaseId || "",
        databaseId: product.databaseId || "",
        variantId: variant?.id || "",
        title: product.title,
        price: product.price,
        image: product.images?.[0] || item.image
      };
    }).filter(Boolean);
    clearStaleStoredCartItems(true);
    applyManagedAnnouncements(catalogue.config);
    if (typeof window.applyManagedHero === "function") {
      window.applyManagedHero(catalogue.config.hero_slides);
    }
    const gallery = (catalogue.config.footer_gallery_images || [])
      .filter((photo) => photo && photo.active !== false)
      .sort((a, b) => a.sort_order - b.sort_order);
    document.querySelectorAll(".about-pose-gallery figure").forEach((figure, index) => {
      const image = figure.querySelector("img");
      const photo = gallery[index];
      figure.hidden = !photo;
      if (!photo || typeof photo.image_url !== "string") return;
      image.src = photo.image_url;
      image.alt = photo.alt_text || "";
    });
    renderDatabaseCategories();
    state.cartStockError = "";
    wishlistIds = loadWishlist();
    state.shippingSettings = {
      ...state.shippingSettings,
      ...(catalogue.shipping || {}),
      free_shipping_threshold: Number(catalogue.config.free_shipping_threshold ?? catalogue.shipping?.free_shipping_threshold ?? 999),
      low_stock_threshold: Number(catalogue.config.low_stock_threshold ?? catalogue.shipping?.low_stock_threshold ?? 3),
      whatsapp_number: catalogue.config.whatsapp_number || catalogue.shipping?.whatsapp_number || WHATSAPP_NUMBER
    };
    updateWishlistCount();
    updateCartUI();
    renderHomeFilterOptions();
    renderHomeProducts();
    renderHomeCategorySections();
    if (state.view === "all-products" || state.view === "new-collection") renderCollectionView();
    if (state.view === "wishlist") renderWishlistView();
    if (state.view === "product-detail" && state.activeProductId) {
      if (PRODUCTS.some((product) => product.id === state.activeProductId)) {
        const expandedAccordionId = document.querySelector(".pdp-accordions .accordion-trigger[aria-expanded='true']")?.id;
        renderProductDetailView();
        if (expandedAccordionId) {
          const trigger = document.getElementById(expandedAccordionId);
          if (trigger) toggleLocalAccordion(trigger);
        }
      } else {
        setView("home");
      }
    }
  } catch (error) {
    console.error("Managed storefront bootstrap is unavailable.", error);
  }
}

function refreshManagedCatalog() {
  if (document.visibilityState === "hidden") return managedCatalogRefreshPromise || managedCatalogReady;
  if (!managedCatalogRefreshPromise) {
    managedCatalogRefreshPromise = loadManagedProducts().finally(() => {
      managedCatalogRefreshPromise = null;
    });
    managedCatalogReady = managedCatalogRefreshPromise;
  }
  return managedCatalogRefreshPromise;
}

function applyManagedAnnouncements(config) {
    const topBar = document.querySelector('.announcement-bar[aria-label="Store announcements"]');
    const topSlides = topBar?.querySelector(".announcement-slides");
    if (topBar && topSlides) {
      topBar.hidden = config.top_announcement_active === false;
      const messages = String(config.top_announcement_text || "").split(/\n|\s*\|\s*/).map((item) => item.trim()).filter(Boolean);
      topSlides.replaceChildren(...messages.map((message, index) => {
        const slide = document.createElement("span");
        slide.className = `announcement-caption${index === 0 ? " active" : ""}`;
        slide.dataset.announcementSlide = String(index);
        slide.textContent = message;
        if (index !== 0) slide.setAttribute("aria-hidden", "true");
        return slide;
      }));
      topBar.dataset.speed = String(config.top_announcement_speed || 40);
    }

    const bottomBar = document.querySelector('.announcement-bar[aria-label="Shopping highlights"]');
    const bottomGroup = bottomBar?.querySelector(".announcement-group");
    if (bottomBar && bottomGroup) {
      bottomBar.hidden = config.bottom_announcement_active === false;
      const message = document.createElement("span");
      message.className = "announcement-caption";
      message.textContent = config.bottom_announcement_text || "";
      const star = document.createElement("span");
      star.className = "announcement-star";
      star.setAttribute("aria-hidden", "true");
      star.textContent = "✦";
      bottomGroup.replaceChildren(message, star);
      bottomBar.dataset.speed = String(config.bottom_announcement_speed || 40);
    }
    if (typeof window.restartManagedAnnouncementRotation === "function") {
      window.restartManagedAnnouncementRotation();
    }
    if (typeof window.refreshAnnouncementTickers === "function") {
      window.refreshAnnouncementTickers();
    }
    if (config.whatsapp_group_url) {
      document.querySelectorAll('a[href^="https://chat.whatsapp.com/"]').forEach((link) => {
        link.href = config.whatsapp_group_url;
      });
    }
  }

function renderDatabaseCategories() {
    const nav = document.querySelector(".shop-category-nav");
    if (!nav || !Array.isArray(state.storeCategories)) return;
    const entries = [
      { name: "ALL", slug: "all", image_url: "assets/all.jpg", special: "all" },
      { name: "NEW DROPS", slug: "new-drops", image_url: "assets/new-drops.jpeg", special: "new-drops" },
      ...state.storeCategories.map((category) => ({
        name: category.name,
        slug: category.name,
        image_url: category.image_url || "assets/all.jpg"
      }))
    ];
    nav.replaceChildren(...entries.map((category, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `collection-category-btn shop-category-card${index === 0 ? " active" : ""}`;
      button.dataset.categoryNav = category.special || category.slug;
      const imageWrap = document.createElement("span");
      imageWrap.className = "shop-category-image";
      const image = document.createElement("img");
      image.src = category.image_url;
      image.alt = "";
      image.width = 600;
      image.height = 600;
      image.loading = "lazy";
      image.decoding = "async";
      imageWrap.append(image);
      const name = document.createElement("span");
      name.className = "shop-category-name";
      name.textContent = category.name;
      button.append(imageWrap, name);
      return button;
    }));
  }

function getCategoryLabel(value) {
    const category = state.storeCategories?.find((item) => item.name === value || item.slug === value);
    return category?.name || CATEGORY_LABELS[value] || value;
}

const CATEGORY_LABELS = {
  "t-shirts": "T-Shirts",
  "long-sleeves": "Long Sleeve T-Shirts",
  "long-sleeve-t-shirts": "Long Sleeve T-Shirts",
  shirts: "Shirts",
  "track-pants": "Track Pants",
  shorts: "Shorts",
  accessories: "Accessories"
};

let state = {
  view: "home",
  currentPage: 1,
  perPage: 4,
  selectedCategory: null,
  selectedFit: null,
  homeFilters: {
    categories: [],
    colors: [],
    sizes: [],
    sort: "featured"
  },
  homeSearchQuery: "",
  homeFilterDraft: null,
  sortBy: "default",
  activeProductId: null,
  productReturnView: null,
  productReturnCategory: null,
  productReturnFit: null,
  productReturnPage: 1,
  sliderIndex: 0,
  selectedSize: "M",
  selectedQty: 1,
  cart: [],
  cartStockError: "",
  cartStockLoading: false,
  checkoutCoupon: null,
  checkoutShipping: null,
  shippingSettings: {
    kerala_fee: 70,
    rest_of_india_fee: 100,
    free_shipping_threshold: 999,
    low_stock_threshold: 3,
    whatsapp_number: WHATSAPP_NUMBER,
    dispatch_window: "24–48 hours",
    kerala_delivery_window: "2–4 working days",
    rest_of_india_delivery_window: "4–7 working days",
    carrier: "India Post"
  },
  storeCategories: [],
  storeConfig: null
};

let sizeGuideReturnFocus = null;
let wishlistIds = new Set();
let storeToastTimer;

function formatRs(amount) {
  return `Rs. ${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatCardRs(amount) {
  return `Rs. ${Number(amount).toLocaleString("en-IN")}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function getProductById(id) {
  return PRODUCTS.find((p) => p.id === id) || null;
}

function isProductSizeAvailable(product, size) {
  return !product.soldOut && product.sizes.includes(size) && !product.unavailableSizes.includes(size);
}

function getAvailableProducts() {
  return PRODUCTS.filter((product) => !product.soldOut);
}

function getProductVariant(product, size) {
  return (product.variants || []).find((variant) => variant.size.toUpperCase() === size.toUpperCase());
}

function getFirstAvailableSize(product) {
  return STANDARD_SIZES.find((size) => isProductSizeAvailable(product, size));
}

function showStoreToast(message) {
  const toast = document.getElementById("storeToast");
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(storeToastTimer);
  storeToastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

function loadWishlist() {
  try {
    const stored = window.localStorage.getItem("pose-wishlist");
    if (!stored) return new Set();

    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== "string")) {
      throw new TypeError("Saved wishlist data is not a list of product IDs.");
    }

    const validIds = parsed.filter((id) => PRODUCTS.some((product) => product.id === id));
    if (validIds.length !== parsed.length) {
      console.warn("Unknown product IDs were ignored in the saved wishlist.");
    }
    return new Set(validIds);
  } catch (error) {
    console.error("Unable to load the saved wishlist.", error);
    showStoreToast("Saved wishlist could not be loaded from this browser.");
    return new Set();
  }
}

function clearStaleStoredCartItems(strict = false) {
  ["pose-cart", "pose_cart"].forEach((key) => {
    let stored;
    try {
      stored = window.localStorage.getItem(key);
    } catch (error) {
      console.error(`Unable to read saved cart data from ${key}.`, error);
      return;
    }
    if (!stored) return;

    try {
      const parsed = JSON.parse(stored);
      const listKey = Array.isArray(parsed) ? "" : Array.isArray(parsed?.items) ? "items" : Array.isArray(parsed?.cart) ? "cart" : null;
      const items = listKey === "" ? parsed : listKey ? parsed[listKey] : null;
      if (!Array.isArray(items)) {
        window.localStorage.removeItem(key);
        console.warn(`Removed malformed saved cart data from ${key}.`);
        return;
      }

      const validItems = items.filter((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        const hasReference = [item.product_id, item.legacy_id, item.id].some((id) =>
          typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)
        );
        if (!hasReference) return false;
        return !strict || Boolean(findProductForCartItem(item) && getProductVariant(findProductForCartItem(item), item.size));
      });
      if (validItems.length === items.length) return;

      if (listKey === "") window.localStorage.setItem(key, JSON.stringify(validItems));
      else window.localStorage.setItem(key, JSON.stringify({ ...parsed, [listKey]: validItems }));
      console.warn(`Removed ${items.length - validItems.length} stale item(s) from ${key}.`);
    } catch (error) {
      console.error(`Unable to clean saved cart data from ${key}.`, error);
    }
  });
}

function saveWishlist(ids) {
  try {
    window.localStorage.setItem("pose-wishlist", JSON.stringify([...ids]));
    return true;
  } catch (error) {
    console.error("Unable to save the wishlist.", error);
    showStoreToast("Wishlist could not be saved. Check your browser storage settings.");
    return false;
  }
}

function updateWishlistCount() {
  const count = document.getElementById("wishlistCount");
  if (count) {
    count.textContent = [...wishlistIds].filter((id) =>
      PRODUCTS.some((product) => product.id === id && !product.soldOut)
    ).length;
  }
}

function updateWishlistButtons(productId) {
  document.querySelectorAll(".pdp-wishlist-toggle[data-wishlist-product-id]").forEach((button) => {
    if (button.dataset.wishlistProductId !== productId) return;
    const isSaved = wishlistIds.has(productId);
    button.setAttribute("aria-pressed", String(isSaved));
    button.setAttribute("aria-label", isSaved ? "Remove from wishlist" : "Add to wishlist");
    button.classList.toggle("is-saved", isSaved);
    button.querySelector("svg").setAttribute("fill", isSaved ? "currentColor" : "none");
  });
}

function toggleWishlist(productId) {
  const product = PRODUCTS.find((item) => item.id === productId);
  if (!product) {
    console.error(`Cannot update wishlist: product "${productId}" was not found.`);
    return;
  }

  const nextWishlist = new Set(wishlistIds);
  const wasSaved = nextWishlist.has(productId);
  if (wasSaved) {
    nextWishlist.delete(productId);
  } else {
    nextWishlist.add(productId);
  }
  if (!saveWishlist(nextWishlist)) return;

  wishlistIds = nextWishlist;
  updateWishlistCount();
  updateWishlistButtons(productId);
  if (state.view === "wishlist") renderWishlistView();
  showStoreToast(wasSaved ? "Removed from wishlist." : "Added to wishlist.");
}

function renderWishlistView() {
  const products = getAvailableProducts().filter((product) => wishlistIds.has(product.id));
  const grid = document.getElementById("wishlistProductGrid");
  const emptyState = document.getElementById("wishlistEmptyState");
  grid.innerHTML = products.map((product) => renderProductCard(product)).join("");
  emptyState.hidden = products.length > 0;
}

function renderProductImageHtml(prod, imgSrc, className = "") {
  const shortTag = prod.title.split(" ").slice(-1)[0];
  if (imgSrc) {
    return `
      <img
        src="${escapeHtml(imgSrc)}"
        alt="${escapeHtml(prod.title)}"
        class="${className}"
        onerror="this.outerHTML='<div class=\\'product-art-fallback\\'><span>POSE</span></div>';"
      />
    `;
  }
  return `<div class="product-art-fallback"><span>POSE</span><span>${escapeHtml(shortTag)}</span></div>`;
}

function updateWhatsAppContactVisibility() {
  const button = document.getElementById("whatsappContactFloat");
  const categorySection = document.getElementById("shopCategorySection");
  if (!button || !categorySection) return;

  const visible = document.body.classList.contains("home-page") &&
    categorySection.getBoundingClientRect().bottom <= 0;
  button.classList.toggle("is-visible", visible);
  button.setAttribute("aria-hidden", String(!visible));
  button.tabIndex = visible ? 0 : -1;
}

function setView(viewName, productId = null, category = null, scrollTarget = null) {
  if (viewName === "product-detail" && state.view !== "product-detail") {
    state.productReturnView = state.view;
    state.productReturnCategory = state.selectedCategory;
    state.productReturnFit = state.selectedFit;
    state.productReturnPage = state.currentPage;
  }

  state.view = viewName;
  document.body.classList.toggle("home-page", viewName === "home");
  document.body.classList.toggle("product-detail-page", viewName === "product-detail");
  updateWhatsAppContactVisibility();
  if (viewName === "all-products") {
    state.selectedCategory = category;
    state.selectedFit = null;
  } else if (viewName !== "product-detail") {
    state.selectedCategory = null;
    state.selectedFit = null;
  }
  if (productId) {
    state.activeProductId = productId;
    state.sliderIndex = 0;
    state.selectedQty = 1;
    const prod = getProductById(productId);
    state.selectedSize = getFirstAvailableSize(prod) || "M";
  }

  document.querySelectorAll(".page-view").forEach((el) => el.classList.remove("active"));

  if (viewName === "home") {
    document.getElementById("homeView").classList.add("active");
  } else if (viewName === "new-collection" || viewName === "all-products") {
    document.getElementById("collectionView").classList.add("active");
    state.currentPage = 1;
    renderCollectionView();
  } else if (viewName === "product-detail") {
    document.getElementById("productDetailView").classList.add("active");
    renderProductDetailView();
  } else if (viewName === "wishlist") {
    document.getElementById("wishlistView").classList.add("active");
    renderWishlistView();
  } else if (viewName === "account") {
    document.getElementById("accountView").classList.add("active");
  }

  closeAllDrawers();
  if (scrollTarget) {
    requestAnimationFrame(() => {
      document.getElementById(scrollTarget).scrollIntoView({ behavior: "smooth", block: "start" });
    });
  } else {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function returnToProductSource() {
  const returnView = state.productReturnView;
  if (returnView === "new-collection" || returnView === "all-products") {
    setView(returnView, null, state.productReturnCategory);
    state.selectedCategory = state.productReturnCategory;
    state.selectedFit = state.productReturnFit;
    state.currentPage = state.productReturnPage;
    renderCollectionView();
    return;
  }

  if (returnView === "home" || returnView === "wishlist") {
    setView(returnView);
    return;
  }

  const product = getProductById(state.activeProductId);
  setView(product.collection === "new-collection" ? "new-collection" : "all-products");
}

function getFilteredProducts() {
  let list = getAvailableProducts();

  if (state.selectedFit) {
    list = list.filter((product) => product.fit === state.selectedFit);
  }

  if (state.selectedCategory) {
    list = list.filter((product) => product.category === state.selectedCategory);
  }

  if (state.view === "new-collection") {
    const newItems = list.filter((p) => p.collection === "new-collection");
    if (newItems.length) list = newItems;
  }

  if (state.sortBy === "price-asc") {
    list.sort((a, b) => a.price - b.price);
  } else if (state.sortBy === "price-desc") {
    list.sort((a, b) => b.price - a.price);
  }

  return list;
}

function renderBreadcrumb(element, collectionName, categoryName = null, productName = null) {
  if (productName) {
    const collectionView = collectionName === "New Collection" ? "new-collection" : "all-products";
    element.innerHTML = `
      <button type="button" class="breadcrumb-link" data-breadcrumb-view="home">Home</button>
      <span class="breadcrumb-separator" aria-hidden="true">/</span>
      <button type="button" class="breadcrumb-link" data-breadcrumb-view="${collectionView}">${collectionName}</button>
      <span class="breadcrumb-separator" aria-hidden="true">/</span>
      <span class="breadcrumb-current" aria-current="page">${productName}</span>
    `;
    return;
  }

  if (categoryName) {
    element.innerHTML = `
      <button type="button" class="breadcrumb-link" data-breadcrumb-view="home">Home</button>
      <span class="breadcrumb-separator" aria-hidden="true">/</span>
      <button type="button" class="breadcrumb-link" data-breadcrumb-view="all-products">All Products</button>
      <span class="breadcrumb-separator" aria-hidden="true">/</span>
      <span class="breadcrumb-current" aria-current="page">${categoryName}</span>
    `;
    return;
  }

  element.innerHTML = `
    <button type="button" class="breadcrumb-link" data-breadcrumb-view="home">Home</button>
    <span class="breadcrumb-separator" aria-hidden="true">/</span>
    <span class="breadcrumb-current" aria-current="page">${collectionName}</span>
  `;
}

function renderProductCard(prod, { showHomeDetails = false } = {}) {
  const cardImages = prod.images && prod.images.length ? prod.images.slice(0, 2) : [""];
  const saleBadge = !prod.soldOut && prod.compareAtPrice
    ? `<span class="product-stock-badge sale">SALE</span>`
    : "";
  const imageSlidesHtml = cardImages
    .map(
      (image, index) => `
        <div class="product-card-image-slide${index === 0 ? " is-active" : ""}" data-image-index="${index}">
          ${renderProductImageHtml(prod, image)}
        </div>
      `
    )
    .join("");
  const imageControlsHtml = cardImages.length > 1
    ? `
      <div class="product-card-image-controls" role="group" aria-label="Product views">
        ${cardImages
          .map(
            (_, index) => `
              <button
                type="button"
                class="product-card-view-button${index === 0 ? " is-active" : ""}"
                aria-label="Show ${index === 0 ? "front" : "back"} view"
                aria-pressed="${index === 0}"
                onclick="event.stopPropagation(); setProductCardImage(this, ${index})"
              ></button>
            `
          )
          .join("")}
      </div>
    `
    : "";
  return `
    <article class="product-card${showHomeDetails ? " home-product-card" : ""}">
      <div class="product-img-wrap" data-product-card-gallery${cardImages.length > 1 ? " data-has-multiple-images" : ""} data-current-image="0" onclick="setView('product-detail', '${escapeHtml(prod.id)}')">
        ${saleBadge}
        ${imageSlidesHtml}
        ${imageControlsHtml}
        <button
          type="button"
          class="product-card-cart"
          aria-label="${prod.soldOut ? "View details for" : "Choose a size for"} ${escapeHtml(prod.title)}"
          onclick="event.stopPropagation(); setView('product-detail', '${escapeHtml(prod.id)}')"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14"></path>
          </svg>
        </button>
      </div>
      <div class="product-card-meta">
        <div class="product-card-top">
          <div class="product-card-title" onclick="setView('product-detail', '${escapeHtml(prod.id)}')">${escapeHtml(prod.title)}</div>
          <div class="product-card-prices">
            <span class="price-current">${formatCardRs(prod.price)}</span>
            ${prod.compareAtPrice ? `<span class="price-strike">${formatCardRs(prod.compareAtPrice)}</span>` : ""}
          </div>
        </div>
      </div>
    </article>
  `;
}

function setProductCardImage(button, index) {
  const gallery = button.closest("[data-product-card-gallery]");
  if (!gallery) return;

  const slides = [...gallery.querySelectorAll(".product-card-image-slide")];
  if (slides.length < 2) return;

  const activeIndex = ((index % slides.length) + slides.length) % slides.length;
  gallery.dataset.currentImage = String(activeIndex);
  slides.forEach((slide, slideIndex) => {
    slide.classList.toggle("is-active", slideIndex === activeIndex);
  });
  gallery.querySelectorAll(".product-card-view-button").forEach((viewButton, buttonIndex) => {
    const isActive = buttonIndex === activeIndex;
    viewButton.classList.toggle("is-active", isActive);
    viewButton.setAttribute("aria-pressed", String(isActive));
  });
}

function cloneHomeFilters(filters) {
  return {
    categories: [...filters.categories],
    colors: [...filters.colors],
    sizes: [...filters.sizes],
    sort: filters.sort
  };
}

function getHomeFilteredProducts(filters = state.homeFilters) {
  const searchQuery = state.homeSearchQuery.trim().toLowerCase();
  let visibleProducts = getAvailableProducts().filter((product) => {
    if (searchQuery) {
      const searchableText = [product.title, product.category, product.color, product.fit]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!searchableText.includes(searchQuery)) return false;
    }
    if (filters.categories.length && !filters.categories.includes(product.category)) return false;
    if (filters.colors.length && !filters.colors.includes(product.color)) return false;
    if (
      filters.sizes.length &&
      !filters.sizes.some(
        (size) =>
          product.sizes.includes(size) &&
          !product.unavailableSizes.includes(size)
      )
    ) {
      return false;
    }
    return true;
  });

  if (filters.sort === "price-asc") {
    visibleProducts.sort((first, second) => first.price - second.price);
  } else if (filters.sort === "price-desc") {
    visibleProducts.sort((first, second) => second.price - first.price);
  } else {
    visibleProducts.sort((first, second) =>
      Number(second.featured) - Number(first.featured) ||
      Number(first.sortOrder || 0) - Number(second.sortOrder || 0)
    );
  }

  return visibleProducts;
}

function renderHomeFilterOptions() {
  const renderCheckboxOptions = (containerId, group, options) => {
    document.getElementById(containerId).innerHTML = options
      .map(({ value, label }) => {
        const id = `home-filter-${group}-${value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        return `
          <label for="${id}">
            <input id="${id}" type="checkbox" data-home-filter="${group}" value="${escapeHtml(value)}" />
            <span>${escapeHtml(label)}</span>
          </label>
        `;
      })
      .join("");
  };

  const availableProducts = getAvailableProducts();
  const categories = [...new Set(availableProducts.map((product) => product.category))].map((value) => ({
    value,
    label: getCategoryLabel(value)
  }));
  const colors = [...new Set(availableProducts.map((product) => product.color))].map((value) => ({
    value,
    label: value
  }));
  const sizes = [...new Set(availableProducts.flatMap((product) => product.sizes))]
    .sort((first, second) => ["XS", "S", "M", "L", "XL"].indexOf(first) - ["XS", "S", "M", "L", "XL"].indexOf(second))
    .map((value) => ({ value, label: value }));

  renderCheckboxOptions("homeFilterCategoryOptions", "categories", categories);
  renderCheckboxOptions("homeFilterColourOptions", "colors", colors);
  renderCheckboxOptions("homeFilterSizeOptions", "sizes", sizes);
}

function syncHomeFilterControls(filters) {
  document.querySelectorAll("[data-home-filter]").forEach((input) => {
    input.checked = filters[input.dataset.homeFilter].includes(input.value);
  });
  document.getElementById("homeFilterSort").value = filters.sort;
}

function updateHomeFilterResultCount(filters) {
  const count = getHomeFilteredProducts(filters).length;
  document.getElementById("homeFilterResultCount").textContent =
    `${count} ${count === 1 ? "product" : "products"}`;
}

function renderHomeProducts() {
  const visibleProducts = getHomeFilteredProducts();
  document.getElementById("homeProductGrid").innerHTML = visibleProducts
    .map((product) => renderProductCard(product, { showHomeDetails: true }))
    .join("");
  document.getElementById("homeProductsCount").textContent =
    `${visibleProducts.length} ${visibleProducts.length === 1 ? "PRODUCT" : "PRODUCTS"}`;
  document.getElementById("homeProductsEmpty").hidden = visibleProducts.length > 0;
}

function renderHomeCategorySections() {
  const container = document.getElementById("homeCategorySections");
  if (!container) return;

  const availableProducts = getAvailableProducts();
  const categories = [...(state.storeCategories || [])]
    .filter((category) => category.is_active !== false)
    .sort((first, second) => Number(first.sort_order || 0) - Number(second.sort_order || 0));

  const sections = categories.flatMap((category, index) => {
    const products = availableProducts
      .filter((product) =>
        product.categoryId === category.id ||
        product.category === category.name ||
        product.categorySlug === category.slug
      )
      .sort((first, second) => Number(first.sortOrder || 0) - Number(second.sortOrder || 0));
    if (!products.length) return [];

    const section = document.createElement("section");
    section.className = "home-category-section";
    section.setAttribute("aria-labelledby", `homeCategoryTitle${index}`);

    const heading = document.createElement("div");
    heading.className = "home-category-heading";
    const title = document.createElement("h2");
    title.id = `homeCategoryTitle${index}`;
    title.textContent = category.name;
    const count = document.createElement("p");
    count.className = "home-category-count";
    count.textContent = `${products.length} ${products.length === 1 ? "PRODUCT" : "PRODUCTS"}`;
    heading.append(title, count);

    const grid = document.createElement("div");
    grid.className = "product-grid home-category-product-grid";
    grid.innerHTML = products.map((product) => renderProductCard(product, { showHomeDetails: true })).join("");
    section.append(heading, grid);
    return [section];
  });

  container.replaceChildren(...sections);
}

function renderCollectionView() {
  renderBreadcrumb(
    document.getElementById("breadcrumbBar"),
    state.view === "new-collection" ? "New Collection" : "All Products",
    getCategoryLabel(state.selectedCategory)
  );

  let activeCategoryNav = "all";
  if (state.view === "new-collection") activeCategoryNav = "new-drops";
  if (state.selectedFit === "oversized") activeCategoryNav = "oversized";
  if (state.selectedCategory) activeCategoryNav = state.selectedCategory;

  document.querySelectorAll(".collection-category-btn").forEach((button) => {
    button.classList.toggle("active", button.dataset.categoryNav === activeCategoryNav);
  });

  const filtered = getFilteredProducts();
  const totalPages = Math.max(1, Math.ceil(filtered.length / state.perPage));
  if (state.currentPage > totalPages) state.currentPage = 1;

  const start = (state.currentPage - 1) * state.perPage;
  const pageItems = filtered.slice(start, start + state.perPage);

  const grid = document.getElementById("productGrid");
  grid.innerHTML = pageItems.map((product) => renderProductCard(product)).join("");

  const pagBar = document.getElementById("paginationBar");
  let pagButtons = "";
  for (let i = 1; i <= totalPages; i++) {
    pagButtons += `<button type="button" class="page-num-btn ${i === state.currentPage ? "active" : ""}" onclick="goToPage(${i})">${i}</button>`;
  }
  if (totalPages > 1) {
    pagButtons += `<button type="button" class="page-num-btn" aria-label="Next page" ${state.currentPage === totalPages ? "disabled" : ""} onclick="nextPage(${totalPages})">&gt;</button>`;
  }
  pagBar.innerHTML = pagButtons;
}

function goToPage(pageNum) {
  state.currentPage = pageNum;
  renderCollectionView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function nextPage(totalPages) {
  if (state.currentPage >= totalPages) return;
  state.currentPage += 1;
  renderCollectionView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderProductDetailView() {
  const prod = getProductById(state.activeProductId);
  const productDisplayTitle = escapeHtml(prod.title);

  document.getElementById("pdpBreadcrumb").innerHTML = `
    <button type="button" class="pdp-back-button" onclick="returnToProductSource()" aria-label="Back to products">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M19 12H5M12 19l-7-7 7-7"></path>
      </svg>
      <span>BACK TO PRODUCTS</span>
    </button>
  `;

  const slidesList = prod.images && prod.images.length ? prod.images : [""];
  const selectedSizeAvailable = isProductSizeAvailable(prod, state.selectedSize);
  const stockStatusText = prod.soldOut
    ? "Sold out"
    : selectedSizeAvailable
      ? "In stock · Dispatches within 24–48 hours"
      : `${state.selectedSize} is sold out`;
  const totalSlides = slidesList.length;
  state.sliderIndex = Math.min(Math.max(state.sliderIndex, 0), totalSlides - 1);
  document.querySelector(".pdp-slider-controls").hidden = totalSlides <= 1;
  const imageBadge = !prod.soldOut && prod.compareAtPrice
    ? `<span class="pdp-image-badge sale">SALE</span>`
    : "";

  const stage = document.getElementById("pdpImageStage");
  stage.innerHTML = `
    ${imageBadge}
    ${renderProductImageHtml(prod, slidesList[state.sliderIndex])}
    <button
      type="button"
      class="pdp-wishlist-toggle${wishlistIds.has(prod.id) ? " is-saved" : ""}"
      data-wishlist-product-id="${escapeHtml(prod.id)}"
      aria-label="${wishlistIds.has(prod.id) ? "Remove from wishlist" : "Add to wishlist"}"
      aria-pressed="${wishlistIds.has(prod.id)}"
      onclick="toggleWishlist('${escapeHtml(prod.id)}')"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="${wishlistIds.has(prod.id) ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"></path>
      </svg>
    </button>
  `;

  const dotsEl = document.getElementById("pdpDots");
  dotsEl.innerHTML = Array.from({ length: totalSlides })
    .map(
      (_, idx) =>
        `<button type="button" class="slider-dot ${idx === state.sliderIndex ? "active" : ""}" onclick="setSliderSlide(${idx})" aria-label="Slide ${idx + 1}"></button>`
    )
    .join("");

  const thumbnailsEl = document.getElementById("pdpThumbnails");
  thumbnailsEl.hidden = totalSlides <= 1;
  thumbnailsEl.innerHTML = totalSlides > 1
    ? slidesList
        .map(
          (image, idx) => `
            <button
              type="button"
              class="pdp-thumbnail${idx === state.sliderIndex ? " is-active" : ""}"
              onclick="setSliderSlide(${idx})"
              aria-label="Show product image ${idx + 1}"
              aria-pressed="${idx === state.sliderIndex}"
            >
              <img src="${image}" alt="" loading="lazy" decoding="async" />
            </button>
          `
        )
        .join("")
    : "";

  const sizeOptionsHtml = STANDARD_SIZES
    .map((size) => {
      const isAvailable = isProductSizeAvailable(prod, size);
      const isSelected = isAvailable && state.selectedSize === size;
      return `
        <button
          type="button"
          class="pdp-size-option${isSelected ? " is-selected" : ""}"
          data-pdp-size="${size}"
          aria-label="${size} ${isAvailable ? "available" : "unavailable"}"
          aria-pressed="${isSelected}"
          ${isAvailable ? `onclick="selectPdpSize('${size}')"` : "disabled"}
        >
          <span>${size}</span>
        </button>
      `;
    })
    .join("");

  document.getElementById("pdpInfoContainer").innerHTML = `
    <div class="pdp-title-price-row">
      <h1 class="pdp-title">${productDisplayTitle}</h1>
    </div>

    <div class="pdp-product-price">
      <span class="price-current">${formatRs(prod.price)}</span>
      ${prod.compareAtPrice ? `<span class="price-strike">${formatRs(prod.compareAtPrice)}</span>` : ""}
    </div>

    <div class="pdp-size-header">
      <span>Size</span>
      <button type="button" class="pdp-size-guide-link" onclick="openSizeGuide('${escapeHtml(prod.id)}', this)">Size Guide</button>
    </div>

    <div class="pdp-size-options" role="group" aria-label="Select your size">
      ${sizeOptionsHtml}
    </div>

    <div class="stock-status-list">
      <div class="status-line">
        <span class="status-dot ${prod.soldOut ? "red" : "green"}"></span>
        <span>${escapeHtml(stockStatusText)}</span>
      </div>
    </div>

    ${
      prod.soldOut || !selectedSizeAvailable
        ? `<button type="button" class="btn-muted-disabled" disabled>${prod.soldOut ? "SOLD OUT" : "SIZE SOLD OUT"}</button>`
        : `
          <div class="pdp-purchase-row">
            <div class="qty-selector-box" role="group" aria-label="Quantity">
              <button type="button" class="qty-btn" id="pdpQtyDecreaseBtn" aria-label="Decrease quantity" onclick="changePdpQty(-1)" ${state.selectedQty <= 1 ? "disabled" : ""}>&minus;</button>
              <span class="qty-value" id="pdpQtyValue" aria-live="polite" aria-atomic="true">${state.selectedQty}</span>
              <button type="button" class="qty-btn" id="pdpQtyIncreaseBtn" aria-label="Increase quantity" onclick="changePdpQty(1)" ${state.selectedQty >= 10 ? "disabled" : ""}>+</button>
            </div>
            <button type="button" class="btn-primary-black" onclick="addToCart('${escapeHtml(prod.id)}', state.selectedSize, state.selectedQty)">
              Add To Bag
            </button>
          </div>
          <button type="button" class="btn-secondary-outline" id="pdpBuyNowBtn" onclick="buyNow('${escapeHtml(prod.id)}')">
            BUY IT NOW
          </button>
        `
    }

    <div class="pdp-trust-grid">
      <div>
        <strong>INDIA POST</strong>
        <span>Dispatch within ${escapeHtml(state.shippingSettings.dispatch_window)}</span>
      </div>
      <div>
        <strong>WHATSAPP SUPPORT</strong>
        <span>Product and order assistance</span>
      </div>
      <div>
        <strong>SHIPPING</strong>
        <span>₹${Number(state.shippingSettings.kerala_fee).toLocaleString("en-IN")} Kerala · ₹${Number(state.shippingSettings.rest_of_india_fee).toLocaleString("en-IN")} elsewhere</span>
      </div>
    </div>

    <div class="pdp-accordions">
      <div class="accordion-item">
        <button type="button" class="accordion-trigger" id="pdpProductDetailsTrigger" aria-expanded="false" aria-controls="pdpProductDetailsPanel" onclick="toggleLocalAccordion(this)">
          <span>Product details</span>
          <span class="accordion-sign" aria-hidden="true">+</span>
        </button>
        <div class="accordion-panel pdp-product-details" id="pdpProductDetailsPanel" aria-labelledby="pdpProductDetailsTrigger">
          <p>${escapeHtml(prod.details)}</p>
          <dl>
            <div>
              <dt>Fit</dt>
              <dd>${escapeHtml(prod.fit)}</dd>
            </div>
            <div>
              <dt>Color</dt>
              <dd>${escapeHtml(prod.color)}</dd>
            </div>
            ${Number.isFinite(Number(prod.fabricGsm)) && Number(prod.fabricGsm) > 0 ? `
              <div>
                <dt>Fabric weight</dt>
                <dd>${escapeHtml(prod.fabricGsm)} GSM</dd>
              </div>
            ` : ""}
          </dl>
          ${prod.washCare ? `<p class="pdp-wash-care">${escapeHtml(prod.washCare)}</p>` : ""}
        </div>
      </div>

      <div class="accordion-item">
        <button type="button" class="accordion-trigger" id="pdpSizeChartTrigger" aria-expanded="false" aria-controls="pdpSizeChartPanel" onclick="toggleLocalAccordion(this)">
          <span>Size chart</span>
          <span class="accordion-sign" aria-hidden="true">+</span>
        </button>
        <div class="accordion-panel" id="pdpSizeChartPanel" aria-labelledby="pdpSizeChartTrigger">${escapeHtml(prod.sizeChart)}</div>
      </div>

      <div class="accordion-item">
        <button type="button" class="accordion-trigger" id="pdpShippingTrigger" aria-expanded="false" aria-controls="pdpShippingPanel" onclick="toggleLocalAccordion(this)">
          <span>Shipping &amp; delivery</span>
          <span class="accordion-sign" aria-hidden="true">+</span>
        </button>
        <div class="accordion-panel" id="pdpShippingPanel" aria-labelledby="pdpShippingTrigger">
          <p>${escapeHtml(prod.shippingInfo || `Orders are dispatched within ${state.shippingSettings.dispatch_window} via ${state.shippingSettings.carrier}. Tracking details are shared on WhatsApp or email.`)}</p>
          <p>Shipping: ₹${Number(state.shippingSettings.kerala_fee).toLocaleString("en-IN")} within Kerala (${escapeHtml(state.shippingSettings.kerala_delivery_window)}); ₹${Number(state.shippingSettings.rest_of_india_fee).toLocaleString("en-IN")} for the rest of India (${escapeHtml(state.shippingSettings.rest_of_india_delivery_window)}).</p>
          <p>Orders are requests until Pose Clothing confirms availability and the order on WhatsApp. Payment is not collected on this website.</p>
        </div>
      </div>

    </div>
  `;
  renderProductRecommendations(prod);
}

function renderProductRecommendations(product) {
  const section = document.getElementById("pdpRecommendations");
  const recommendations = PRODUCTS
    .filter((item) => item.id !== product.id && !item.soldOut)
    .sort((a, b) => Number(b.category === product.category) - Number(a.category === product.category))
    .slice(0, 4);

  if (!recommendations.length) {
    section.hidden = true;
    section.innerHTML = "";
    return;
  }

  section.hidden = false;
  section.innerHTML = `
    <h2 id="pdpRecommendationsTitle">Recommended for you</h2>
    <div class="product-grid">${recommendations.map((item) => renderProductCard(item)).join("")}</div>
  `;
}

function setSliderSlide(index) {
  const prod = getProductById(state.activeProductId);
  const totalSlides = prod.images?.length || 1;
  state.sliderIndex = ((index % totalSlides) + totalSlides) % totalSlides;
  renderProductDetailView();
}

function stepSlider(delta) {
  const prod = getProductById(state.activeProductId);
  const total = prod.images?.length || 1;
  state.sliderIndex = (state.sliderIndex + delta + total) % total;
  renderProductDetailView();
}

function selectPdpSize(sz) {
  const product = getProductById(state.activeProductId);
  if (!STANDARD_SIZES.includes(sz) || !isProductSizeAvailable(product, sz)) {
    showStoreToast("That size is unavailable.");
    return;
  }

  state.selectedSize = sz;
  document.querySelectorAll(".pdp-size-option").forEach((option) => {
    const isSelected = option.dataset.pdpSize === sz;
    option.classList.toggle("is-selected", isSelected);
    option.setAttribute("aria-pressed", String(isSelected));
  });
  const statusText = document.querySelector(".stock-status-list .status-line span:last-child");
  if (statusText) statusText.textContent = "In stock · Dispatches within 24–48 hours";
  const quantity = document.getElementById("pdpQtyValue");
  if (quantity) quantity.textContent = state.selectedQty;
  const increase = document.getElementById("pdpQtyIncreaseBtn");
  if (increase) increase.disabled = state.selectedQty >= 10;
}

function changePdpQty(delta) {
  state.selectedQty = Math.max(1, Math.min(10, state.selectedQty + delta));
  const el = document.getElementById("pdpQtyValue");
  if (el) el.textContent = state.selectedQty;
  const decreaseButton = document.getElementById("pdpQtyDecreaseBtn");
  if (decreaseButton) decreaseButton.disabled = state.selectedQty <= 1;
  const increaseButton = document.getElementById("pdpQtyIncreaseBtn");
  if (increaseButton) increaseButton.disabled = state.selectedQty >= 10;
}

function openSizeGuide(productId, trigger) {
  const product = getProductById(productId);
  const rows = product.sizeChart.split("|").map((entry) => {
    const [size, measurement] = entry.split(":");
    const parsedMeasurement = measurement.trim().match(/^(.*?)(\d+(?:\s*-\s*\d+)?)\s*in$/i);
    if (!parsedMeasurement) {
      return `<tr><th scope="row">${size.trim()}</th><td colspan="3">${measurement.trim()}</td></tr>`;
    }

    const inches = parsedMeasurement[2].split(/\s*-\s*/).map(Number);
    const centimeters = inches.map((value) => Math.round(value * 2.54));
    return `
      <tr>
        <th scope="row">${size.trim()}</th>
        <td>${parsedMeasurement[1].trim()}</td>
        <td>${inches.join("-")}</td>
        <td>${centimeters.join("-")}</td>
      </tr>
    `;
  });

  sizeGuideReturnFocus = trigger;
  document.getElementById("sizeGuideProductName").textContent = product.title;
  document.getElementById("sizeGuideRows").innerHTML = rows.join("");
  document.getElementById("sizeGuideModal").hidden = false;
  document.body.classList.add("size-guide-open");
  document.getElementById("sizeGuideCloseBtn").focus();
}

function closeSizeGuide(restoreFocus = true) {
  const modal = document.getElementById("sizeGuideModal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove("size-guide-open");
  if (restoreFocus && sizeGuideReturnFocus?.isConnected) sizeGuideReturnFocus.focus();
  sizeGuideReturnFocus = null;
}

function toggleLocalAccordion(btn) {
  const panel = btn.nextElementSibling;
  const sign = btn.querySelector(".accordion-sign");
  if (!panel) return;
  const isOpen = panel.classList.contains("open");
  const accordionGroup = btn.closest(".pdp-accordions");
  if (accordionGroup) {
    accordionGroup.querySelectorAll(".accordion-trigger").forEach((trigger) => {
      if (trigger === btn) return;
      const otherPanel = trigger.nextElementSibling;
      if (otherPanel) otherPanel.classList.remove("open");
      trigger.setAttribute("aria-expanded", "false");
      const otherSign = trigger.querySelector(".accordion-sign");
      if (otherSign) otherSign.textContent = "+";
    });
  }
  panel.classList.toggle("open", !isOpen);
  btn.setAttribute("aria-expanded", String(!isOpen));
  if (sign) sign.textContent = isOpen ? "+" : "−";
}

function addToCart(productId, size, qty) {
  const prod = getProductById(productId);
  if (!isProductSizeAvailable(prod, size)) {
    showStoreToast("That size is sold out or unavailable.");
    return false;
  }
  const existing = state.cart.find((item) => item.id === productId && item.size === size);
  if (existing) {
    if (!Number.isInteger(qty) || qty < 1 || existing.qty + qty > 10) {
      showStoreToast("Maximum 10 items per size in one order.");
      return false;
    }
    existing.qty += qty;
    existing.product_id = prod.databaseId || existing.product_id || "";
    existing.databaseId = existing.product_id;
    existing.variantId = getProductVariant(prod, size)?.id || existing.variantId || "";
  } else {
    if (!Number.isInteger(qty) || qty < 1 || qty > 10) {
      showStoreToast("Choose a valid quantity (maximum 10 per size).");
      return false;
    }
    state.cart.push({
      id: prod.id,
      product_id: prod.databaseId || "",
      databaseId: prod.databaseId || "",
      variantId: getProductVariant(prod, size)?.id || "",
      title: prod.title,
      price: prod.price,
      size,
      qty,
      image: prod.images?.[0] || ""
    });
  }
  state.cartStockError = "";
  clearCheckoutCoupon();
  state.checkoutShipping = null;
  showCheckoutDetails(false);
  wishlistIds = loadWishlist();
  updateWishlistCount();
  updateCartUI();
  openCartDrawer();
  return true;
}

function updateCartItemQty(index, delta) {
  const item = state.cart[index];
  if (!item) return;
  if (item.qty + delta > 10) {
    showStoreToast("Maximum 10 items per size in one order.");
    return;
  }
  item.qty += delta;
  if (item.qty <= 0) {
    state.cart.splice(index, 1);
  }
  state.cartStockError = "";
  clearCheckoutCoupon();
  state.checkoutShipping = null;
  updateCartUI();
}

function clearCheckoutCoupon() {
  state.checkoutCoupon = null;
  const input = document.getElementById("checkoutCouponCode");
  const message = document.getElementById("checkoutCouponMessage");
  if (input) input.value = "";
  if (message) message.textContent = "";
}

function checkoutItems() {
  return state.cart.map((item) => ({
    product_id: cartProductId(item),
    variant_id: item.variantId || undefined,
    size: item.size,
    quantity: item.qty
  }));
}

async function refreshCartInventory(requireConnectedProducts = false) {
  state.cart.forEach((item) => {
    const product = findProductForCartItem(item);
    if (!product?.databaseId) return;
    item.id = product.id;
    item.product_id = product.databaseId;
    item.databaseId = product.databaseId;
    item.variantId = getProductVariant(product, item.size)?.id || "";
  });
  const itemReferences = state.cart.map(cartProductReference);
  if (requireConnectedProducts && itemReferences.some((reference) => !reference)) {
    throw new Error("A product in your bag could not be matched to the live catalogue. Refresh the page and try again.");
  }
  const productIds = [...new Set(itemReferences.filter(Boolean))];
  if (!productIds.length || window.location.protocol === "file:") return;

  state.cartStockLoading = true;
  updateCartUI();
  try {
    const products = await Promise.all(productIds.map(async (productId) => {
      const response = await fetch(`/api/products/${encodeURIComponent(productId)}`, {
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      const product = await response.json();
      if (!response.ok) throw new Error(product.error || "Live stock could not be checked. Please try again.");
      if (!product || (product.databaseId !== productId && product.id !== productId) || !Array.isArray(product.variants) ||
          product.variants.some((variant) => !variant || typeof variant.size !== "string" ||
            typeof variant.available !== "boolean")) {
        throw new TypeError("The live stock response is invalid.");
      }
      return product;
    }));

    products.forEach((product) => {
      const index = PRODUCTS.findIndex((entry) =>
        entry.databaseId === product.databaseId || entry.id === product.id
      );
      if (index >= 0) PRODUCTS[index] = product;
    });
    state.cart.forEach((item) => {
      const product = findProductForCartItem(item);
      if (!product?.databaseId) return;
      item.id = product.id;
      item.variantId = getProductVariant(product, item.size)?.id || "";
      item.product_id = product.databaseId;
      item.databaseId = product.databaseId;
    });
    state.cartStockError = "";
  } finally {
    state.cartStockLoading = false;
    updateCartUI();
  }
}

function getCartStockMessage(item) {
  if (!cartProductId(item)) return "Live stock not connected";
  const product = findProductForCartItem(item);
  if (!product || !product.sizes.includes(item.size)) return "Live stock unavailable";
  if (!isProductSizeAvailable(product, item.size)) return "Sold Out";
  return "Availability rechecked at checkout";
}

function getCartStockClass(item) {
  if (!cartProductId(item)) return "is-unavailable";
  const product = findProductForCartItem(item);
  if (!product || !product.sizes.includes(item.size) || !isProductSizeAvailable(product, item.size)) return "is-unavailable";
  return "is-available";
}

async function startCheckout() {
  const button = document.getElementById("startCheckoutBtn");
  button.disabled = true;
  button.textContent = "CHECKING LIVE STOCK…";
  state.cartStockError = "";
  updateCartUI();
  try {
    await managedCatalogReady;
    await refreshCartInventory(true);
    if (state.cart.some((item) => !isDatabaseProductId(cartProductId(item)))) {
      throw new Error("A product in your bag could not be linked to a Supabase product. Refresh the page and try again.");
    }
    const unavailableItem = state.cart.find((item) => {
      const product = findProductForCartItem(item);
      return !product || !isProductSizeAvailable(product, item.size);
    });
    if (unavailableItem) {
      state.cartStockError = `${unavailableItem.title} (${unavailableItem.size}): ${getCartStockMessage(unavailableItem)}.`;
      updateCartUI();
      return;
    }
    const response = await fetch("/api/store/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "availability", items: checkoutItems() })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Live stock could not be confirmed. Please review your bag.");
    showCheckoutDetails(true);
  } catch (requestError) {
    state.cartStockError = requestError.message;
    updateCartUI();
  } finally {
    button.disabled = false;
    button.textContent = "ORDER THROUGH WHATSAPP";
  }
}

function renderCheckoutTotals() {
  const subtotal = state.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const stateName = document.querySelector("#customerCheckoutForm [name='state']")?.value || "";
  const threshold = Number(state.shippingSettings.free_shipping_threshold ?? 999);
  const freeShipping = subtotal >= threshold;
  const shippingFee = state.checkoutShipping?.shipping_fee ??
    (stateName ? (freeShipping ? 0 : stateName === "Kerala" ? state.shippingSettings.kerala_fee : state.shippingSettings.rest_of_india_fee) : null);
  const discount = state.checkoutCoupon?.discount_amount || 0;
  document.getElementById("checkoutSubtotal").textContent = formatRs(subtotal);
  document.getElementById("checkoutDiscount").textContent = `− ${formatRs(discount)}`;
  document.getElementById("checkoutShipping").textContent = shippingFee === null ? "Choose state" : formatRs(shippingFee);
  document.getElementById("checkoutTotal").textContent = shippingFee === null
    ? "Choose state"
    : formatRs(Math.max(0, subtotal - discount) + Number(shippingFee));
  const progress = document.getElementById("cartShippingProgress");
  const message = document.getElementById("cartShippingMessage");
  const fill = document.getElementById("cartShippingProgressFill");
  const track = progress?.querySelector(".cart-shipping-progress-track");
  const caption = document.getElementById("cartShippingCaption");
  const percentage = threshold <= 0 ? 100 : Math.min(100, Math.round(subtotal / threshold * 100));
  if (progress && message && fill && track && caption) {
    progress.classList.toggle("is-unlocked", freeShipping);
    message.textContent = freeShipping
      ? "FREE SHIPPING UNLOCKED"
      : `Add ${formatRs(Math.max(0, threshold - subtotal))} more for FREE SHIPPING`;
    fill.style.width = `${percentage}%`;
    track.setAttribute("aria-valuenow", String(percentage));
    caption.textContent = `${state.shippingSettings.carrier} · Free shipping over ${formatRs(threshold)}`;
  }
}

function showCheckoutDetails(show) {
  const bagActions = document.getElementById("cartBagActions");
  const checkoutForm = document.getElementById("customerCheckoutForm");
  const shippingProgress = document.getElementById("cartShippingProgress");
  bagActions.hidden = show;
  checkoutForm.hidden = !show;
  shippingProgress.hidden = state.cart.length === 0;
  document.getElementById("cartDrawer").classList.toggle("checkout-active", show);
  if (show) {
    checkoutForm.querySelector("h3").focus();
    document.getElementById("cartDrawerFooter").scrollTop = 0;
  }
}

async function loadCheckoutShippingSettings() {
  if (window.location.protocol === "file:") return;
  try {
    const response = await fetch("/api/store/checkout?action=shipping", { cache: "no-store", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Shipping settings request failed (${response.status}).`);
    const settings = await response.json();
    if (!Number.isFinite(Number(settings.kerala_fee)) || !Number.isFinite(Number(settings.rest_of_india_fee)) ||
        !Number.isFinite(Number(settings.free_shipping_threshold ?? 999))) {
      throw new TypeError("Shipping fee settings are invalid.");
    }
    state.shippingSettings = { ...state.shippingSettings, ...settings };
    const shippingCopy = `INDIA POST · ₹${settings.kerala_fee} KERALA · ₹${settings.rest_of_india_fee} REST OF INDIA`;
    const announcement = document.querySelector('[data-announcement-slide="1"]');
    if (announcement) announcement.textContent = shippingCopy;
    renderCheckoutTotals();
  } catch (error) {
    console.warn("Could not load the current shipping settings; the checkout displays the published standard rates.", error);
  }
}

async function updateCheckoutShippingQuote() {
  const stateName = document.querySelector("#customerCheckoutForm [name='state']").value;
  state.checkoutShipping = null;
  document.getElementById("checkoutError").textContent = "";
  if (!stateName) {
    renderCheckoutTotals();
    return;
  }
  try {
    const response = await fetch("/api/store/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "shipping", state: stateName, items: checkoutItems() })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Shipping fees are unavailable.");
    state.checkoutShipping = result;
  } catch (error) {
    document.getElementById("checkoutError").textContent = error.message;
  }
  renderCheckoutTotals();
}

function updateCartUI() {
  const totalCount = state.cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById("cartCount").textContent = totalCount;

  const body = document.getElementById("cartDrawerBody");
  const footer = document.getElementById("cartDrawerFooter");

  if (state.cart.length === 0) {
    showCheckoutDetails(false);
    document.getElementById("cartShippingProgress").hidden = true;
    footer.style.display = "none";
    body.innerHTML = `
      <div class="cart-empty-state">
        <div class="cart-empty-title">Your bag is empty</div>
        <button type="button" class="btn-primary-black" style="max-width:220px;" onclick="setView('all-products')">
          CONTINUE SHOPPING
        </button>
      </div>
    `;
    return;
  }

  footer.style.display = "block";
  document.getElementById("cartShippingProgress").hidden = false;
  body.innerHTML = state.cart
    .map(
      (item, idx) => `
        <div class="cart-item-row">
          <div class="cart-item-thumb">
            ${item.image ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" onerror="this.parentElement.textContent='POSE';" />` : "POSE"}
          </div>
          <div class="cart-item-details">
            <div class="cart-item-title">${escapeHtml(item.title)}</div>
            <div class="cart-item-meta">Size: ${escapeHtml(item.size)} &bull; ${formatRs(item.price)}</div>
            <div class="cart-item-stock ${getCartStockClass(item)}">${escapeHtml(state.cartStockLoading && item.databaseId ? "Checking live stock…" : getCartStockMessage(item))}</div>
            <div class="cart-item-actions">
              <div class="qty-mini-box">
                <button type="button" onclick="updateCartItemQty(${idx}, -1)">&minus;</button>
                <span>${item.qty}</span>
                <button type="button" onclick="updateCartItemQty(${idx}, 1)">+</button>
              </div>
              <strong>${formatRs(item.price * item.qty)}</strong>
            </div>
          </div>
        </div>
      `
    )
    .join("");
  if (state.cartStockError) {
    body.insertAdjacentHTML("afterbegin", `<p class="cart-stock-error" role="status">${escapeHtml(state.cartStockError)}</p>`);
  }
  renderCheckoutTotals();
}

function openWhatsAppWithText(message) {
  const number = String(state.shippingSettings.whatsapp_number || WHATSAPP_NUMBER).replace(/\D/g, "");
  const url = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener");
}

async function buyNow(productId) {
  const button = document.getElementById("pdpBuyNowBtn");
  if (!button || button.disabled) return;
  button.disabled = true;
  button.textContent = "CHECKING LIVE STOCK…";
  try {
    if (addToCart(productId, state.selectedSize, state.selectedQty)) {
      await startCheckout();
    }
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = "BUY IT NOW";
    }
  }
}

async function checkoutCartOnWhatsApp(event) {
  event.preventDefault();
  const form = document.getElementById("customerCheckoutForm");
  const submitButton = document.getElementById("whatsappCheckoutBtn");
  const error = document.getElementById("checkoutError");
  error.textContent = "";
  if (!state.cart.length) {
    error.textContent = "Your bag is empty.";
    return;
  }
  if (state.cart.some((item) => !cartProductId(item))) {
    error.textContent = "This product is not connected to the live stock catalogue yet. Please contact us on WhatsApp.";
    return;
  }
  if (state.cart.some((item) => !isDatabaseProductId(cartProductId(item)))) {
    error.textContent = "A product in your bag could not be matched to the live stock catalogue. Please refresh and try again.";
    return;
  }

  const values = Object.fromEntries(new FormData(form).entries());
  if (values.coupon_code && !state.checkoutCoupon) {
    error.textContent = "Apply the coupon or clear its code before submitting the request.";
    return;
  }
  const popup = window.open("about:blank", "_blank");
  submitButton.disabled = true;
  submitButton.textContent = "SAVING YOUR REQUEST…";
  document.getElementById("cartDrawer").classList.add("checkout-pending");
  try {
    const response = await fetch("/api/store/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        action: "order",
        customer_name: values.customer_name,
        customer_phone: values.customer_phone,
        customer_email: values.customer_email,
        address: values.address,
        city: values.city,
        district: values.district,
        state: values.state,
        pincode: values.pincode,
        items: checkoutItems(),
        coupon_code: state.checkoutCoupon?.code || "",
        privacy_consent: form.elements.privacy_consent.checked,
        website: values.website
      })
    });
    const order = await response.json();
    if (!response.ok) throw new Error(order.error || "Your order request could not be saved.");

    const itemLines = order.items.map((item, index) =>
      `${index + 1}. ${item.product_name} | ${item.color} / ${item.size} | Qty ${item.quantity} | ${formatRs(item.unit_price * item.quantity)}`
    );
    const message = [
      "Hello *Pose Clothing*, I submitted an order request on the website.",
      `*Order reference:* ${order.order_number}`,
      "",
      ...itemLines,
      "",
      `*Items:* ${formatRs(order.subtotal)}`,
      ...(order.discount_amount ? [`*Coupon ${order.coupon_code}:* −${formatRs(order.discount_amount)}`] : []),
      `*Shipping:* ${formatRs(order.shipping_fee)}${order.shipping_status === "FREE"
        ? ` (Free Shipping ₹${Number(order.free_shipping_threshold).toLocaleString("en-IN")}+ unlocked)`
        : " (shipping fee)"}`,
      `*Estimated total:* ${formatRs(order.total)}`,
      "",
      `*Name:* ${order.customer_name}`,
      `*WhatsApp:* ${order.customer_phone}`,
      `*Delivery address:* ${order.delivery_address}`,
      `*Dispatch:* ${order.dispatch_window}`,
      `*Estimated delivery:* ${order.delivery_window}`,
      "",
      "Please confirm availability and this order on WhatsApp. I understand this is a request, not a payment."
    ].join("\n");
    const whatsappNumber = String(order.whatsapp_number || state.shippingSettings.whatsapp_number || WHATSAPP_NUMBER).replace(/\D/g, "");
    const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
    if (popup && !popup.closed) popup.location.href = whatsappUrl;
    else window.location.assign(whatsappUrl);
    state.cart = [];
    clearCheckoutCoupon();
    state.checkoutShipping = null;
    form.reset();
    document.getElementById("checkoutCouponMessage").textContent = "";
    updateCartUI();
    showStoreToast(`Request ${order.order_number} saved. Confirm it with us on WhatsApp.`);
  } catch (requestError) {
    if (popup && !popup.closed) popup.close();
    error.textContent = requestError.message;
  } finally {
    document.getElementById("cartDrawer").classList.remove("checkout-pending");
    submitButton.disabled = false;
    submitButton.textContent = "SAVE REQUEST & CONTINUE TO WHATSAPP";
  }
}

function openHomeFilterModal() {
  closeAllDrawers();
  state.homeFilterDraft = cloneHomeFilters(state.homeFilters);
  syncHomeFilterControls(state.homeFilterDraft);
  document.getElementById("homeFilterModal").hidden = false;
  document.body.classList.add("home-filter-open");
  document.getElementById("homeFilterOpenBtn").setAttribute("aria-expanded", "true");
  updateHomeFilterResultCount(state.homeFilterDraft);
  document.getElementById("homeFilterCloseBtn").focus();
}

function closeHomeFilterModal(restoreFocus = true) {
  const modal = document.getElementById("homeFilterModal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  state.homeFilterDraft = null;
  document.body.classList.remove("home-filter-open");
  document.getElementById("homeFilterOpenBtn").setAttribute("aria-expanded", "false");
  if (restoreFocus) document.getElementById("homeFilterOpenBtn").focus();
}

function closeAllDrawers() {
  closeSizeGuide(false);
  document.getElementById("sideMenu").classList.remove("open");
  document.getElementById("cartDrawer").classList.remove("open");
  document.getElementById("drawerBackdrop").classList.remove("open");
  document.getElementById("searchDrawer").classList.remove("open");
  closeHomeFilterModal(false);
}

function openCartDrawer() {
  document.getElementById("sideMenu").classList.remove("open");
  showCheckoutDetails(false);
  document.getElementById("cartDrawer").classList.add("open");
  document.getElementById("drawerBackdrop").classList.add("open");
  if (state.cart.length && window.location.protocol !== "file:") {
    managedCatalogReady.then(() => refreshCartInventory()).catch((error) => {
      state.cartStockError = error.message;
      updateCartUI();
    });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  clearStaleStoredCartItems();
  const siteSplash = document.getElementById("siteSplash");
  const splashStartedAt = performance.now();
  let splashDismissalStarted = false;
  const dismissSiteSplash = () => {
    if (splashDismissalStarted) return;
    splashDismissalStarted = true;

    const minimumVisibleTime = 1250;
    const remainingTime = Math.max(0, minimumVisibleTime - (performance.now() - splashStartedAt));
    window.setTimeout(() => {
      siteSplash.classList.add("is-ready");
      window.setTimeout(() => {
        siteSplash.classList.add("is-hiding");
        document.body.classList.remove("site-splash-active");
        window.setTimeout(() => siteSplash.remove(), 600);
      }, 350);
    }, remainingTime);
  };

  if (document.readyState === "complete") {
    dismissSiteSplash();
  } else {
    window.addEventListener("load", dismissSiteSplash, { once: true });
  }
  window.setTimeout(dismissSiteSplash, 10000);

  updateCartUI();

  const mobileThemeToggle = document.getElementById("mobileThemeToggleBtn");
  const setMobileTheme = (isDark) => {
    document.body.classList.toggle("mobile-dark", isDark);
    mobileThemeToggle.setAttribute("aria-pressed", String(isDark));
    mobileThemeToggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    window.localStorage.setItem("pose-mobile-theme", isDark ? "dark" : "light");
  };
  setMobileTheme(window.localStorage.getItem("pose-mobile-theme") === "dark");
  mobileThemeToggle.addEventListener("click", () => {
    setMobileTheme(!document.body.classList.contains("mobile-dark"));
  });

  const announcementBar = document.querySelector('.announcement-bar[aria-label="Store announcements"]');
  if (announcementBar) {
    const previousAnnouncement = announcementBar.querySelector(".announcement-prev");
    const nextAnnouncement = announcementBar.querySelector(".announcement-next");
    let activeAnnouncementIndex = Math.max(
      0,
      [...announcementBar.querySelectorAll("[data-announcement-slide]")].findIndex((slide) => slide.classList.contains("active"))
    );
    let announcementRotationTimer;

    const stopAnnouncementRotation = () => window.clearInterval(announcementRotationTimer);
    const showAnnouncement = (index) => {
      const announcementSlides = [...announcementBar.querySelectorAll("[data-announcement-slide]")];
      if (!announcementSlides.length) return;
      activeAnnouncementIndex = (index + announcementSlides.length) % announcementSlides.length;
      announcementSlides.forEach((slide, slideIndex) => {
        const isActive = slideIndex === activeAnnouncementIndex;
        slide.classList.toggle("active", isActive);
        slide.setAttribute("aria-hidden", String(!isActive));
      });
    };
    const startAnnouncementRotation = () => {
      stopAnnouncementRotation();
      const announcementSlides = [...announcementBar.querySelectorAll("[data-announcement-slide]")];
      if (
        announcementSlides.length < 2
        || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        || document.hidden
      ) {
        return;
      }

      announcementRotationTimer = window.setInterval(() => {
        showAnnouncement(activeAnnouncementIndex + 1);
      }, Math.max(1500, 7000 - Number(announcementBar.dataset.speed || 40) * 100));
    };
    window.restartManagedAnnouncementRotation = startAnnouncementRotation;

    previousAnnouncement.addEventListener("click", () => {
      showAnnouncement(activeAnnouncementIndex - 1);
      startAnnouncementRotation();
    });
    nextAnnouncement.addEventListener("click", () => {
      showAnnouncement(activeAnnouncementIndex + 1);
      startAnnouncementRotation();
    });
    announcementBar.addEventListener("focusin", stopAnnouncementRotation);
    announcementBar.addEventListener("focusout", (event) => {
      if (!announcementBar.contains(event.relatedTarget)) startAnnouncementRotation();
    });
    document.addEventListener("visibilitychange", startAnnouncementRotation);
    startAnnouncementRotation();
  }

  const announcementTickers = [...document.querySelectorAll(".announcement-bar")]
    .map((bar) => ({
      bar,
      track: bar.querySelector(".announcement-track"),
      group: bar.querySelector(".announcement-group"),
      copies: 0,
      barWidth: 0,
      groupWidth: 0,
    }))
    .filter((ticker) => ticker.track && ticker.group);
  let announcementResizeTimer;

  const updateAnnouncementTickers = () => {
    announcementTickers.forEach((ticker) => {
      const barWidth = ticker.bar.clientWidth;
      const groupWidth = ticker.group.getBoundingClientRect().width;
      if (!barWidth || !groupWidth) return;

      const copies = Math.ceil(barWidth / groupWidth) + 1;
      if (
        copies === ticker.copies
        && barWidth === ticker.barWidth
        && groupWidth === ticker.groupWidth
      ) {
        return;
      }

      const sequence = document.createElement("div");
      sequence.className = "announcement-sequence";
      sequence.appendChild(ticker.group);
      for (let index = 1; index < copies; index += 1) {
        const copy = ticker.group.cloneNode(true);
        copy.setAttribute("aria-hidden", "true");
        sequence.appendChild(copy);
      }

      const duplicate = sequence.cloneNode(true);
      duplicate.setAttribute("aria-hidden", "true");
      ticker.track.replaceChildren(sequence, duplicate);
      ticker.track.style.setProperty(
        "--announcement-duration",
        `${sequence.getBoundingClientRect().width / Math.max(5, Number(ticker.bar.dataset.speed) || 40)}s`
      );

      ticker.copies = copies;
      ticker.barWidth = barWidth;
      ticker.groupWidth = groupWidth;
    });
  };

  window.refreshAnnouncementTickers = updateAnnouncementTickers;
  updateAnnouncementTickers();
  window.addEventListener("resize", () => {
    window.clearTimeout(announcementResizeTimer);
    announcementResizeTimer = window.setTimeout(updateAnnouncementTickers, 100);
    updateWhatsAppContactVisibility();
  });

  window.addEventListener("scroll", () => {
    const hdr = document.getElementById("siteHeader");
    hdr.classList.toggle("scrolled", window.scrollY > 10);
    updateWhatsAppContactVisibility();
  });
  updateWhatsAppContactVisibility();

  let heroCards = [...document.querySelectorAll(".hero-card")];
  let heroDots = [...document.querySelectorAll(".hero-dot")];
  const heroStack = document.querySelector(".hero-stack");
  let activeHeroIndex = Math.max(0, heroCards.findIndex((card) => card.classList.contains("active")));
  let heroRotationTimer;
  let heroTransitionTimer;
  let heroSwipeStartX = null;
  let suppressHeroClick = false;
  let heroKeyboardFocus = false;
  const updateHeroSelection = () => {
    heroCards.forEach((card, cardIndex) => {
      const isActive = cardIndex === activeHeroIndex;
      card.setAttribute("aria-hidden", String(!isActive));
      card.setAttribute("tabindex", isActive ? "0" : "-1");
    });
    heroDots.forEach((dot, dotIndex) => {
      dot.classList.toggle("active", dotIndex === activeHeroIndex);
      dot.setAttribute("aria-pressed", String(dotIndex === activeHeroIndex));
    });
  };
  const renderManagedHero = (slides) => {
    if (!Array.isArray(slides) || slides.length < 1 || slides.length > 8) return;
    const validImage = (value) =>
      typeof value === "string" &&
      (/^assets\/[A-Za-z0-9._/-]+$/.test(value) && !value.split("/").includes("..") ||
        /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[^\s"'<>]*)?$/i.test(value));
    const validSlides = slides.filter((slide) =>
      slide && validImage(slide.desktop_image) && validImage(slide.mobile_image) &&
      ["all-products", "new-collection"].includes(slide.link_target) &&
      typeof slide.cta_label === "string" && slide.active !== false
    ).sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
    if (!validSlides.length) {
      heroCards.forEach((card) => card.remove());
      heroCards = [];
      heroDots = [];
      heroStack.querySelector(".hero-dots").replaceChildren();
      stopHeroRotation();
      return;
    }

    const cardNodes = validSlides.map((slide, index) => {
      const card = document.createElement("div");
      card.className = `hero-card${index === 0 ? " active" : ""}`;
      card.dataset.goto = slide.link_target;
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", index === 0 ? "0" : "-1");
      card.setAttribute("aria-label", `Slide ${index + 1} of ${validSlides.length}: ${slide.cta_label}`);
      if (index !== 0) card.setAttribute("aria-hidden", "true");
      const image = document.createElement("div");
      image.className = `hero-placeholder hero-bg-${(index % 4) + 1}`;
      image.style.setProperty("--managed-hero-desktop", `url("${slide.desktop_image}")`);
      image.style.setProperty("--managed-hero-mobile", `url("${slide.mobile_image}")`);
      const cta = document.createElement("span");
      cta.className = "hero-shop-now";
      cta.setAttribute("aria-hidden", "true");
      cta.textContent = slide.cta_label.slice(0, 32);
      card.append(image, cta);
      return card;
    });
    const dotNodes = validSlides.map((slide, index) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = `hero-dot${index === 0 ? " active" : ""}`;
      dot.dataset.heroSlide = String(index);
      dot.setAttribute("aria-label", `Show slide ${index + 1}`);
      dot.setAttribute("aria-pressed", String(index === 0));
      return dot;
    });
    heroStack.querySelectorAll(".hero-card").forEach((card) => card.remove());
    heroStack.prepend(...cardNodes);
    heroStack.querySelector(".hero-dots").replaceChildren(...dotNodes);
    heroCards = cardNodes;
    heroDots = dotNodes;
    activeHeroIndex = 0;
    updateHeroSelection();
    startHeroRotation();
  };
  window.applyManagedHero = renderManagedHero;
  const showHero = (index, direction = null) => {
    if (!heroCards.length) return;
    const previousIndex = activeHeroIndex;
    const nextIndex = (index + heroCards.length) % heroCards.length;
    if (nextIndex === previousIndex) {
      updateHeroSelection();
      return;
    }

    if (direction === null) {
      const forwardDistance = (nextIndex - previousIndex + heroCards.length) % heroCards.length;
      direction = forwardDistance <= heroCards.length / 2 ? 1 : -1;
    }

    window.clearTimeout(heroTransitionTimer);
    heroCards.forEach((card) => {
      card.classList.remove("is-leaving-left", "is-leaving-right", "is-entering-left");
    });

    const previousCard = heroCards[previousIndex];
    const nextCard = heroCards[nextIndex];
    if (direction < 0) {
      nextCard.classList.add("is-entering-left");
      void nextCard.offsetWidth;
    }

    previousCard.classList.remove("active");
    previousCard.classList.add(direction > 0 ? "is-leaving-left" : "is-leaving-right");
    nextCard.classList.add("active");
    nextCard.classList.remove("is-entering-left");
    activeHeroIndex = nextIndex;
    updateHeroSelection();

    heroTransitionTimer = window.setTimeout(() => {
      heroCards.forEach((card) => {
        card.classList.remove("is-leaving-left", "is-leaving-right");
      });
    }, 750);
  };

  const stopHeroRotation = () => window.clearInterval(heroRotationTimer);
  const startHeroRotation = () => {
    stopHeroRotation();
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || document.hidden
      || heroCards.length < 2
      || !document.body.classList.contains("home-page")
      || (heroKeyboardFocus && heroStack.contains(document.activeElement))
    ) {
      return;
    }

    heroRotationTimer = window.setInterval(() => {
      showHero(activeHeroIndex + 1, 1);
    }, 2500);
  };

  updateHeroSelection();
  startHeroRotation();
  document.getElementById("prevHeroBtn").addEventListener("click", () => {
    showHero(activeHeroIndex - 1, -1);
    startHeroRotation();
  });
  document.getElementById("nextHeroBtn").addEventListener("click", () => {
    showHero(activeHeroIndex + 1, 1);
    startHeroRotation();
  });
  heroStack.addEventListener("click", (event) => {
    const dot = event.target.closest("[data-hero-slide]");
    if (dot && heroStack.contains(dot)) {
      showHero(Number(dot.dataset.heroSlide));
      startHeroRotation();
      return;
    }
    const card = event.target.closest(".hero-card");
    if (!card || !heroStack.contains(card)) return;
    if (suppressHeroClick) {
      event.preventDefault();
      return;
    }
    const targetView = card.getAttribute("data-goto");
    if (targetView) setView(targetView === "home" ? "all-products" : targetView);
  });

  document.addEventListener("keydown", () => {
    heroKeyboardFocus = true;
  }, true);
  document.addEventListener("pointerdown", () => {
    heroKeyboardFocus = false;
  }, true);
  heroStack.addEventListener("focusin", () => {
    if (heroKeyboardFocus) stopHeroRotation();
  });
  heroStack.addEventListener("focusout", (event) => {
    if (!heroStack.contains(event.relatedTarget)) startHeroRotation();
  });
  document.addEventListener("visibilitychange", startHeroRotation);

  heroStack.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") heroSwipeStartX = event.clientX;
  });
  heroStack.addEventListener("pointerup", (event) => {
    if (heroSwipeStartX === null) return;
    const swipeDistance = event.clientX - heroSwipeStartX;
    heroSwipeStartX = null;
    if (Math.abs(swipeDistance) < 45) return;

    suppressHeroClick = true;
    const direction = swipeDistance < 0 ? 1 : -1;
    showHero(activeHeroIndex + direction, direction);
    startHeroRotation();
    window.setTimeout(() => {
      suppressHeroClick = false;
    }, 0);
  });
  heroStack.addEventListener("pointercancel", () => {
    heroSwipeStartX = null;
  });

  heroStack.addEventListener("keydown", (event) => {
    const card = event.target.closest(".hero-card");
    if (!card || !heroStack.contains(card) || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    const targetView = card.getAttribute("data-goto");
    if (targetView) setView(targetView === "home" ? "all-products" : targetView);
  });
  document.addEventListener("click", (event) => {
    const button = event.target.closest(".collection-category-btn");
    if (!button) return;
    const nav = button.dataset.categoryNav;
    state.selectedCategory = null;
    state.selectedFit = null;

    if (nav === "all") {
      setView("all-products");
    } else if (nav === "new-drops") {
      setView("new-collection");
    } else if (nav === "oversized") {
      setView("all-products");
      state.selectedFit = "oversized";
      state.currentPage = 1;
      renderCollectionView();
    } else {
      setView("all-products", null, nav);
    }
  });

  renderHomeFilterOptions();
  const homeProductSearch = document.getElementById("homeProductSearch");
  homeProductSearch.addEventListener("input", () => {
    state.homeSearchQuery = homeProductSearch.value;
    renderHomeProducts();
  });
  document.getElementById("homeFilterOpenBtn").addEventListener("click", openHomeFilterModal);
  document.getElementById("homeFilterCloseBtn").addEventListener("click", () => closeHomeFilterModal());
  document.getElementById("homeFilterBackdrop").addEventListener("click", () => closeHomeFilterModal());
  document.getElementById("homeFilterModal").addEventListener("change", (event) => {
    if (!state.homeFilterDraft) return;
    const input = event.target;
    if (input.id === "homeFilterSort") {
      state.homeFilterDraft.sort = input.value;
    } else if (input.matches("[data-home-filter]")) {
      const selectedValues = state.homeFilterDraft[input.dataset.homeFilter];
      state.homeFilterDraft[input.dataset.homeFilter] = input.checked
        ? [...selectedValues, input.value]
        : selectedValues.filter((value) => value !== input.value);
    }
    updateHomeFilterResultCount(state.homeFilterDraft);
  });
  document.getElementById("homeFilterResetBtn").addEventListener("click", () => {
    state.homeFilterDraft = {
      categories: [],
      colors: [],
      sizes: [],
      sort: "featured"
    };
    syncHomeFilterControls(state.homeFilterDraft);
    updateHomeFilterResultCount(state.homeFilterDraft);
  });
  document.getElementById("homeFilterApplyBtn").addEventListener("click", () => {
    state.homeFilters = cloneHomeFilters(state.homeFilterDraft);
    renderHomeProducts();
    closeHomeFilterModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.getElementById("homeFilterModal").hidden) {
      closeHomeFilterModal();
    }
  });

  document.getElementById("homeViewAllProductsBtn").addEventListener("click", () => {
    setView("all-products");
  });
  document.getElementById("wishlistContinueShoppingBtn").addEventListener("click", () => {
    setView("all-products");
  });

  renderHomeProducts();
  managedCatalogReady = refreshManagedCatalog();
  window.setInterval(() => {
    if (document.visibilityState !== "hidden") refreshManagedCatalog();
  }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") refreshManagedCatalog();
  });
  loadCheckoutShippingSettings();

  document.querySelectorAll(".nav-link-item[data-view], .desktop-nav-link[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setView(btn.getAttribute("data-view"));
    });
  });

  document.querySelectorAll(".breadcrumb-bar").forEach((breadcrumb) => {
    breadcrumb.addEventListener("click", (event) => {
      const link = event.target.closest("[data-breadcrumb-view]");
      if (link) setView(link.getAttribute("data-breadcrumb-view"));
    });
  });

  const startWhatsAppOrder = () => {
    openWhatsAppWithText("Hello *Pose Clothing*, I would like to inquire / place an order.");
  };
  document.getElementById("menuWaOrderBtn").addEventListener("click", startWhatsAppOrder);
  document.getElementById("desktopWaOrderBtn").addEventListener("click", startWhatsAppOrder);
  document.getElementById("whatsappContactFloat").addEventListener("click", startWhatsAppOrder);

  document.getElementById("openMenuBtn").addEventListener("click", () => {
    document.getElementById("sideMenu").classList.add("open");
    document.getElementById("drawerBackdrop").classList.add("open");
  });
  document.getElementById("openAccountBtn").addEventListener("click", () => {
    setView("account");
  });
  document.getElementById("menuSearchBtn").addEventListener("click", () => {
    closeAllDrawers();
    document.getElementById("openSearchBtn").click();
  });

  document.getElementById("brandLogo").addEventListener("click", (event) => {
    event.preventDefault();
    setView("home");
  });

  document.getElementById("closeMenuBtn").addEventListener("click", closeAllDrawers);
  document.getElementById("openCartBtn").addEventListener("click", openCartDrawer);
  document.getElementById("closeCartBtn").addEventListener("click", closeAllDrawers);
  document.getElementById("drawerBackdrop").addEventListener("click", closeAllDrawers);
  document.getElementById("startCheckoutBtn").addEventListener("click", startCheckout);
  document.getElementById("backToBagBtn").addEventListener("click", () => showCheckoutDetails(false));
  document.getElementById("customerCheckoutForm").addEventListener("submit", checkoutCartOnWhatsApp);
  document.querySelector("#customerCheckoutForm [name='state']").addEventListener("change", updateCheckoutShippingQuote);
  document.getElementById("applyCheckoutCouponBtn").addEventListener("click", async () => {
    const message = document.getElementById("checkoutCouponMessage");
    const button = document.getElementById("applyCheckoutCouponBtn");
    const code = document.getElementById("checkoutCouponCode").value.trim();
    if (!code) {
      state.checkoutCoupon = null;
      message.textContent = "Enter a coupon code first.";
      renderCheckoutTotals();
      return;
    }
    button.disabled = true;
    message.textContent = "Checking coupon…";
    try {
      const response = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "coupon", code, items: checkoutItems() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "This coupon could not be applied.");
      state.checkoutCoupon = result;
      message.textContent = `${result.code} applied.`;
      renderCheckoutTotals();
    } catch (error) {
      state.checkoutCoupon = null;
      message.textContent = error.message;
      renderCheckoutTotals();
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("checkoutCouponCode").addEventListener("input", () => {
    if (state.checkoutCoupon?.code !== document.getElementById("checkoutCouponCode").value.trim().toUpperCase()) {
      state.checkoutCoupon = null;
      document.getElementById("checkoutCouponMessage").textContent = "";
      renderCheckoutTotals();
    }
  });
  document.getElementById("prevImgBtn").addEventListener("click", () => stepSlider(-1));
  document.getElementById("nextImgBtn").addEventListener("click", () => stepSlider(1));
  document.getElementById("sizeGuideCloseBtn").addEventListener("click", () => closeSizeGuide());
  document.getElementById("sizeGuideBackdrop").addEventListener("click", () => closeSizeGuide());
  document.getElementById("sizeGuideModal").addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusable = [...event.currentTarget.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((element) => !element.classList.contains("size-guide-backdrop"));
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSizeGuide();
  });

  const searchDrawer = document.getElementById("searchDrawer");
  const searchInput = document.getElementById("searchInput");
  const searchResults = document.getElementById("searchResults");

  document.getElementById("openSearchBtn").addEventListener("click", () => {
    searchDrawer.classList.toggle("open");
    if (searchDrawer.classList.contains("open")) {
      searchInput.focus();
    }
  });

  document.getElementById("closeSearchBtn").addEventListener("click", () => {
    searchDrawer.classList.remove("open");
    searchInput.value = "";
    searchResults.innerHTML = "";
  });

  searchInput.addEventListener("input", () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      searchResults.innerHTML = "";
      return;
    }
    const matches = getAvailableProducts().filter((p) => p.title.toLowerCase().includes(q));
    if (!matches.length) {
      searchResults.innerHTML = `<div class="search-result-item">No products found</div>`;
      return;
    }
    searchResults.innerHTML = matches
      .map(
        (m) => `
          <div class="search-result-item" onclick="setView('product-detail', '${escapeHtml(m.id)}')">
            <span>${escapeHtml(m.title)}</span>
            <strong>${formatRs(m.price)}</strong>
          </div>
        `
      )
      .join("");
  });

  document.getElementById("filterToggleBtn").addEventListener("click", () => {
    const panel = document.getElementById("filterControlsPanel");
    panel.style.display = panel.style.display === "none" ? "flex" : "none";
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderCollectionView();
  });

  const newsletterForm = document.getElementById("newsletterForm");
  const newsletterStatus = document.getElementById("newsletterStatus");
  newsletterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = newsletterForm.querySelector('button[type="submit"]');
    const formData = new FormData(newsletterForm);
    newsletterStatus.classList.remove("is-error");
    newsletterStatus.textContent = "Saving your email…";
    submitButton.disabled = true;

    try {
      const response = await fetch("/api/store/newsletter", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.get("email"),
          website: formData.get("website")
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Your subscription could not be saved.");
      newsletterForm.reset();
      newsletterStatus.textContent = "Thanks for subscribing.";
    } catch (error) {
      console.error("Newsletter subscription could not be saved.", error);
      newsletterStatus.classList.add("is-error");
      newsletterStatus.textContent = error.message || "Your subscription could not be saved. Please try again.";
    } finally {
      submitButton.disabled = false;
    }
  });

});