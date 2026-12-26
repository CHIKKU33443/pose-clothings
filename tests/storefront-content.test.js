const assert = require("node:assert/strict");
const { test } = require("node:test");
const publicContentHandler = require("../api/store/content");
const adminContentHandler = require("../api/admin/content");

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

function configureSupabaseEnv() {
  process.env.SUPABASE_URL = "https://database.example";
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.ADMIN_EMAILS = "admin@example.com";
}

function saveEnv(names) {
  return Object.fromEntries(names.map((name) => [name, process.env[name]]));
}

function restoreEnv(previousEnv) {
  Object.entries(previousEnv).forEach(([name, value]) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  });
}

test("public content endpoint returns managed content without caching", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAILS"];
  const previousEnv = saveEnv(envNames);
  configureSupabaseEnv();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    assert.match(url, /store_config\?select=hero_slides,footer_gallery_images/);
    return {
      ok: true,
      json: async () => [{ hero_slides: [], footer_gallery_images: [] }]
    };
  };

  try {
    const response = createResponse();
    await publicContentHandler({ method: "GET" }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["Cache-Control"], /no-store/);
    assert.deepEqual(response.body, { hero_slides: [], footer_images: [] });
  } finally {
    global.fetch = originalFetch;
    restoreEnv(previousEnv);
  }
});

test("admin content endpoint rejects invalid gallery data before writing", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAILS"];
  const previousEnv = saveEnv(envNames);
  configureSupabaseEnv();
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url) => {
    requests.push(url);
    return {
      ok: true,
      json: async () => ({ email: "admin@example.com" })
    };
  };

  try {
    const response = createResponse();
    await adminContentHandler({
      method: "PATCH",
      headers: {
        host: "poseclothings.in",
        origin: "https://poseclothings.in",
        cookie: "pose_admin_access=test-token"
      },
      body: { hero_slides: [], footer_images: [] }
    }, response);
    assert.equal(response.statusCode, 400);
    assert.equal(requests.length, 1);
    assert.match(requests[0], /auth\/v1\/user$/);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(previousEnv);
  }
});
