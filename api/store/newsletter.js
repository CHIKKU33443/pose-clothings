const {
  getConfig,
  sendJson,
  requireSameOrigin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");
const { addBrevoSubscriber } = require("../../lib/brevo");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!requireSameOrigin(req, res)) return;
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
    return sendJson(res, 415, { error: "Send the subscription as JSON." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter a valid email address." });
  }
  if (typeof body.website === "string" && body.website.trim()) {
    return sendJson(res, 400, { error: "The subscription could not be accepted." });
  }
  if (typeof body.email !== "string" || body.email.length > 254) {
    return sendJson(res, 400, { error: "Enter a valid email address." });
  }

  const email = body.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    return sendJson(res, 400, { error: "Enter a valid email address." });
  }

  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error("Newsletter backend is not configured.", error.message);
    return sendJson(res, 503, { error: "Subscriptions are temporarily unavailable." });
  }

  try {
    const response = await supabaseRequest(config, "newsletter_subscribers?on_conflict=email", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: { email, is_active: true, unsubscribed_at: null }
    });
    if (!response.ok) {
      console.error("Newsletter subscriber could not be saved.", response.status);
      return sendJson(res, 503, { error: "Your subscription could not be saved. Please try again later." });
    }
    if (process.env.BREVO_API_KEY && process.env.BREVO_NEWSLETTER_LIST_ID &&
        process.env.NEWSLETTER_FROM_EMAIL) {
      await addBrevoSubscriber(email);
    }
  } catch (error) {
    console.error("Newsletter subscriber request failed.", error);
    return sendJson(res, 503, {
      error: error.message.includes("newsletter sync failed")
        ? error.message
        : "Subscriptions are temporarily unavailable."
    });
  }

  return sendJson(res, 200, { message: "Subscription saved." });
};
