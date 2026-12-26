function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY;
  const listId = Number(process.env.BREVO_NEWSLETTER_LIST_ID);
  const fromEmail = (process.env.NEWSLETTER_FROM_EMAIL || "").trim().toLowerCase();
  const fromName = (process.env.NEWSLETTER_FROM_NAME || "Pose Clothing").trim();
  if (!apiKey || !Number.isInteger(listId) || listId <= 0 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail) || !fromName || fromName.length > 80) {
    throw new Error("Brevo API key, newsletter list ID, and verified sender settings are required.");
  }
  return { apiKey, listId, fromEmail, fromName };
}

async function brevoRequest(config, path, options = {}) {
  const response = await fetch(`https://api.brevo.com/v3/${path}`, {
    method: options.method || "GET",
    headers: {
      "api-key": config.apiKey,
      Accept: "application/json",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
  const text = await response.text();
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = {};
    }
  }
  return { ok: response.ok, status: response.status, payload };
}

async function addBrevoSubscriber(email) {
  const config = getBrevoConfig();
  const result = await brevoRequest(config, "contacts", {
    method: "POST",
    body: {
      email,
      listIds: [config.listId],
      updateEnabled: true
    }
  });
  if (!result.ok) {
    console.error("Brevo subscriber sync failed.", result.status, result.payload.code || "");
    throw new Error("Your email was saved, but newsletter sync failed. Please try subscribing again.");
  }
}

module.exports = { getBrevoConfig, brevoRequest, addBrevoSubscriber };
