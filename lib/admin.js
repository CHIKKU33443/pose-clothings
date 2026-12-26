const ACCESS_COOKIE = "pose_admin_access";
const REFRESH_COOKIE = "pose_admin_refresh";

function getConfig() {
  const config = {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    adminEmails: (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  };

  if (!config.url || !config.anonKey || !config.serviceKey || config.adminEmails.length === 0) {
    throw new Error("Missing required Supabase or admin allowlist environment variables.");
  }

  config.url = config.url.replace(/\/+$/, "");
  return config;
}

function sendJson(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  Object.entries(headers).forEach(([name, value]) => res.setHeader(name, value));
  res.end(JSON.stringify(body));
}

function cookieValue(req, name) {
  const cookies = (req.headers.cookie || "").split(";");
  const cookie = cookies.find((part) => part.trim().startsWith(`${name}=`));
  if (!cookie) return "";
  return decodeURIComponent(cookie.trim().slice(name.length + 1));
}

function cookieOptions(req, maxAge) {
  const secure = req.headers["x-forwarded-proto"] === "https" || process.env.VERCEL === "1";
  return `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function setSessionCookies(req, res, accessToken, refreshToken) {
  res.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=${encodeURIComponent(accessToken)}; ${cookieOptions(req, 3600)}`,
    `${REFRESH_COOKIE}=${encodeURIComponent(refreshToken)}; ${cookieOptions(req, 60 * 60 * 24 * 30)}`
  ]);
}

function clearSessionCookies(req, res) {
  res.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=; ${cookieOptions(req, 0)}`,
    `${REFRESH_COOKIE}=; ${cookieOptions(req, 0)}`
  ]);
}

function isAllowedAdmin(email, config) {
  return typeof email === "string" && config.adminEmails.includes(email.toLowerCase());
}

function requireSameOrigin(req, res) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) {
    sendJson(res, 403, { error: "Request origin could not be verified." });
    return false;
  }

  try {
    if (new URL(origin).host.toLowerCase() !== host.toLowerCase()) {
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return false;
    }
  } catch {
    sendJson(res, 403, { error: "Request origin could not be verified." });
    return false;
  }
  return true;
}

async function getAdminSession(req, res, config) {
  const accessToken = cookieValue(req, ACCESS_COOKIE);
  const refreshToken = cookieValue(req, REFRESH_COOKIE);
  if (!accessToken && !refreshToken) return null;

  const verifyToken = async (token) => {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return null;
    const user = await response.json();
    return isAllowedAdmin(user.email, config) ? user : null;
  };

  try {
    if (accessToken) {
      const user = await verifyToken(accessToken);
      if (user) return { accessToken, user };
    }

    if (refreshToken) {
      const response = await fetch(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ refresh_token: refreshToken })
      });
      if (response.ok) {
        const session = await response.json();
        const user = isAllowedAdmin(session.user && session.user.email, config)
          ? session.user
          : await verifyToken(session.access_token);
        if (user) {
          setSessionCookies(req, res, session.access_token, session.refresh_token);
          return { accessToken: session.access_token, user };
        }
      }
    }
  } catch (error) {
    console.error("Admin session verification failed.", error);
    throw new Error("Unable to verify the admin session.");
  }

  clearSessionCookies(req, res);
  return null;
}

async function requireAdmin(req, res, config) {
  const session = await getAdminSession(req, res, config);
  if (session) return session;
  sendJson(res, 401, { error: "Please sign in again." });
  return null;
}

async function readJsonBody(req) {
  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > 1024 * 1024) throw new Error("Request is too large.");

  if (req.body && typeof req.body === "object") {
    if (Array.isArray(req.body)) throw new Error("A JSON object is required.");
    return req.body;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 1024) throw new Error("Request is too large.");
    chunks.push(chunk);
  }
  const rawBody = Buffer.concat(chunks).toString("utf8");
  if (!rawBody) return {};
  const parsed = JSON.parse(rawBody);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("A JSON object is required.");
  }
  return parsed;
}

async function supabaseRequest(config, path, options = {}) {
  return fetch(`${config.url}/rest/v1/${path}`, {
    method: options.method || "GET",
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      "Content-Type": "application/json",
      ...(options.prefer ? { Prefer: options.prefer } : {})
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
}

module.exports = {
  getConfig,
  sendJson,
  setSessionCookies,
  clearSessionCookies,
  isAllowedAdmin,
  requireSameOrigin,
  getAdminSession,
  requireAdmin,
  readJsonBody,
  supabaseRequest
};
