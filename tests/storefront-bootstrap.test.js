const assert = require("node:assert/strict");
const test = require("node:test");
const handler = require("../api/store/bootstrap");
const { loadCatalog } = require("../lib/catalog");

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = JSON.parse(body);
    }
  };
}

test("storefront bootstrap returns managed public data without exposing server credentials", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAILS"];
  const previousEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const originalFetch = global.fetch;
  Object.assign(process.env, {
    SUPABASE_URL: "https://database.example",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "never-return-this",
    ADMIN_EMAILS: "admin@example.com"
  });

  global.fetch = async (url) => {
    if (url.includes("/products?select=")) return { ok: true, json: async () => [] };
    if (url.includes("/store_config?")) {
      return { ok: true, json: async () => [{ id: true, free_shipping_threshold: 999, hero_slides: [], footer_gallery_images: [] }] };
    }
    if (url.includes("/categories?")) return { ok: true, json: async () => [] };
    if (url.includes("/store_settings?")) return { ok: true, json: async () => [{ value: { kerala_fee: 70 } }] };
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = createResponse();
    await handler({ method: "GET", headers: { host: "pose.example" } }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["Cache-Control"], /no-store/);
    assert.equal(response.body.config.free_shipping_threshold, 999);
    assert.deepEqual(response.body.products, []);
    assert.deepEqual(response.body.categories, []);
    assert.equal(JSON.stringify(response.body).includes("never-return-this"), false);
  } finally {
    global.fetch = originalFetch;
    envNames.forEach((name) => {
      if (previousEnv[name] === undefined) delete process.env[name];
      else process.env[name] = previousEnv[name];
    });
  }
});

test("catalog products use their linked category name and slug", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (url.includes("/products?select=")) {
      return {
        ok: true,
        json: async () => [{
          id: "12345678-1234-4123-8123-123456789abc",
          legacy_id: null,
          name: "Heavyweight Tee",
          slug: "heavyweight-tee",
          category: "tee",
          category_id: "87654321-4321-4123-8123-cba987654321",
          selling_price: 999,
          mrp: 1199,
          is_active: true
        }]
      };
    }
    if (url.includes("/product_variants?")) return { ok: true, json: async () => [] };
    if (url.includes("/product_images?")) return { ok: true, json: async () => [] };
    if (url.includes("/categories?")) {
      return {
        ok: true,
        json: async () => [{
          id: "87654321-4321-4123-8123-cba987654321",
          name: "T-Shirts",
          slug: "t-shirts"
        }]
      };
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const catalog = await loadCatalog({
      url: "https://database.example",
      anonKey: "anon-key",
      serviceKey: "server-only-key"
    });
    assert.equal(catalog.products[0].category, "T-Shirts");
    assert.equal(catalog.products[0].categoryId, "87654321-4321-4123-8123-cba987654321");
    assert.equal(catalog.products[0].categorySlug, "t-shirts");
  } finally {
    global.fetch = originalFetch;
  }
});
