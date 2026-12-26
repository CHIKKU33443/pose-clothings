const {
  getConfig,
  sendJson,
  setSessionCookies,
  clearSessionCookies,
  isAllowedAdmin,
  requireSameOrigin,
  getAdminSession,
  readJsonBody
} = require("../../lib/admin");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin authentication is not configured yet." });
  }

  if (req.method === "GET") {
    try {
      const session = await getAdminSession(req, res, config);
      if (!session) return sendJson(res, 401, { error: "Please sign in." });
      return sendJson(res, 200, { email: session.user.email });
    } catch (error) {
      console.error(error);
      return sendJson(res, 503, { error: "Unable to verify the admin session." });
    }
  }

  if (!requireSameOrigin(req, res)) return;

  if (req.method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: "Enter a valid sign-in request." });
    }
    if (
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      body.email.length > 254 ||
      body.password.length < 1 ||
      body.password.length > 256
    ) {
      return sendJson(res, 400, { error: "Enter a valid email and password." });
    }

    try {
      const response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email: body.email.trim(), password: body.password })
      });
      const session = await response.json();
      if (!response.ok || !session.access_token || !session.refresh_token) {
        return sendJson(res, 401, { error: "Email or password is incorrect." });
      }
      if (!isAllowedAdmin(session.user && session.user.email, config)) {
        await fetch(`${config.url}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${session.access_token}`
          }
        });
        return sendJson(res, 403, { error: "This account is not permitted to access the admin panel." });
      }

      setSessionCookies(req, res, session.access_token, session.refresh_token);
      return sendJson(res, 200, { email: session.user.email });
    } catch (error) {
      console.error("Admin sign-in failed.", error);
      return sendJson(res, 502, { error: "Sign-in service is temporarily unavailable." });
    }
  }

  if (req.method === "DELETE") {
    try {
      const accessToken = req.headers.cookie
        ? req.headers.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("pose_admin_access="))
        : "";
      const token = accessToken ? decodeURIComponent(accessToken.slice("pose_admin_access=".length)) : "";
      if (token) {
        const response = await fetch(`${config.url}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${token}`
          }
        });
        if (!response.ok && response.status !== 401) {
          clearSessionCookies(req, res);
          return sendJson(res, 502, { error: "Session could not be revoked; sign-in cookies were cleared." });
        }
      }
      clearSessionCookies(req, res);
      return sendJson(res, 200, { ok: true });
    } catch (error) {
      console.error("Admin sign-out failed.", error);
      clearSessionCookies(req, res);
      return sendJson(res, 502, { error: "Sign-out could not be confirmed; sign-in cookies were cleared." });
    }
  }

  res.setHeader("Allow", "GET, POST, DELETE");
  return sendJson(res, 405, { error: "Method not allowed." });
};
