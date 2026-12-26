const assert = require("node:assert/strict");
const test = require("node:test");
const handler = require("../api/store/newsletter");

function createResponse() {
  return {
    headers: {},
    statusCode: 0,
    body: "",
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    }
  };
}

test("newsletter endpoint saves normalized email and rejects invalid or cross-origin requests", async () => {
  const envNames = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAILS"];
  const previousEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const previousFetch = global.fetch;
  const calls = [];
  Object.assign(process.env, {
    SUPABASE_URL: "https://database.example",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "server-only-key",
    ADMIN_EMAILS: "admin@example.com"
  });
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 204 };
  };

  const makeRequest = (email, headers = {}) => ({
    method: "POST",
    headers: {
      host: "pose.example",
      origin: "https://pose.example",
      "content-type": "application/json",
      ...headers
    },
    body: { email }
  });

  try {
    const success = createResponse();
    await handler(makeRequest("  Person@Example.com  "), success);
    assert.equal(success.statusCode, 200);
    assert.equal(JSON.parse(success.body).message, "Subscription saved.");
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      "https://database.example/rest/v1/newsletter_subscribers?on_conflict=email"
    );
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      email: "person@example.com",
      is_active: true,
      unsubscribed_at: null
    });
    assert.equal(calls[0].options.headers.Authorization, "Bearer server-only-key");
    assert.match(calls[0].options.headers.Prefer, /resolution=merge-duplicates/);

    const invalid = createResponse();
    await handler(makeRequest("not-an-email"), invalid);
    assert.equal(invalid.statusCode, 400);
    assert.equal(calls.length, 1);

    const crossOrigin = createResponse();
    await handler(makeRequest("person@example.com", { origin: "https://other.example" }), crossOrigin);
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(calls.length, 1);
  } finally {
    global.fetch = previousFetch;
    envNames.forEach((name) => {
      if (previousEnv[name] === undefined) delete process.env[name];
      else process.env[name] = previousEnv[name];
    });
  }
});
