const {
  getConfig,
  sendJson,
  requireSameOrigin,
  requireAdmin,
  readJsonBody,
  supabaseRequest
} = require("../../lib/admin");
const { getBrevoConfig, brevoRequest } = require("../../lib/brevo");

const EMAIL_LIMIT = 300;

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
}

function validHttpsUrl(value) {
  if (!value) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function campaignHtml(heading, body, ctaLabel, ctaUrl) {
  const paragraphs = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .map((line) => `<p style="margin:0 0 16px;line-height:1.7">${escapeHtml(line)}</p>`).join("");
  const cta = ctaLabel && ctaUrl
    ? `<p style="margin:28px 0"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 22px;background:#111;color:#fff;text-decoration:none">${escapeHtml(ctaLabel)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f6f5f0;color:#111;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f5f0;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff"><tr><td style="padding:36px 28px"><p style="margin:0 0 22px;font-weight:bold;letter-spacing:.12em">POSE CLOTHING</p><h1 style="font-size:26px;line-height:1.25">${escapeHtml(heading)}</h1>${paragraphs}${cta}<hr style="border:0;border-top:1px solid #e2e0d8;margin:28px 0"><p style="font-size:12px;color:#666;line-height:1.6">You received this email because you subscribed to Pose Clothing updates.<br><a href="{{ unsubscribe }}" style="color:#555">Unsubscribe</a></p></td></tr></table></td></tr></table></body></html>`;
}

async function updateCampaignLog(config, id, body) {
  const response = await supabaseRequest(config, `newsletter_campaigns?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
    prefer: "return=minimal"
  });
  if (!response.ok) {
    console.error("Newsletter campaign log update failed.", response.status);
    throw new Error("The campaign state could not be saved.");
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (req.method !== "GET" && !requireSameOrigin(req, res)) return;

  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error(error.message);
    return sendJson(res, 503, { error: "Admin backend is not configured yet." });
  }
  if (!await requireAdmin(req, res, config)) return;

  if (req.method === "GET") {
    const [subscriberResponse, campaignResponse] = await Promise.all([
      supabaseRequest(config, "newsletter_subscribers?select=email&is_active=eq.true&limit=1000"),
      supabaseRequest(config, "newsletter_campaigns?select=id,campaign_name,subject,status,recipient_count,brevo_campaign_id,error_message,created_at,sent_at&order=created_at.desc&limit=30")
    ]);
    if (!subscriberResponse.ok || !campaignResponse.ok) {
      console.error("Admin newsletter data request failed.", subscriberResponse.status, campaignResponse.status);
      return sendJson(res, 502, { error: "Newsletter data could not be loaded. Check the database migration." });
    }
    const [subscribers, campaigns] = await Promise.all([subscriberResponse.json(), campaignResponse.json()]);
    return sendJson(res, 200, {
      active_subscribers: subscribers.length,
      subscriber_count_capped: subscribers.length === 1000,
      campaigns,
      brevo_configured: Boolean(
        process.env.BREVO_API_KEY &&
        process.env.BREVO_NEWSLETTER_LIST_ID &&
        process.env.NEWSLETTER_FROM_EMAIL
      )
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, 400, { error: "Enter valid campaign details." });
  }
  if (body.action === "sync") {
    let brevo;
    try {
      brevo = getBrevoConfig();
    } catch (error) {
      return sendJson(res, 503, { error: "Configure Brevo API, list ID, and verified sender in Vercel first." });
    }
    const subscribersResponse = await supabaseRequest(
      config,
      "newsletter_subscribers?select=email&is_active=eq.true&order=subscribed_at.asc&limit=1000"
    );
    if (!subscribersResponse.ok) return sendJson(res, 502, { error: "Subscriber records could not be loaded." });
    const subscribers = await subscribersResponse.json();
    if (subscribers.length > EMAIL_LIMIT) {
      return sendJson(res, 413, { error: `This one-time sync is limited to ${EMAIL_LIMIT} existing subscribers. New subscribers sync automatically.` });
    }
    const outcomes = new Array(subscribers.length);
    let nextSubscriber = 0;
    await Promise.all(Array.from({ length: Math.min(8, subscribers.length) }, async () => {
      while (nextSubscriber < subscribers.length) {
        const index = nextSubscriber++;
        const result = await brevoRequest(brevo, "contacts", {
          method: "POST",
          body: { email: subscribers[index].email, listIds: [brevo.listId], updateEnabled: true }
        });
        outcomes[index] = result.ok;
      }
    }));
    const failed = outcomes.filter((ok) => !ok).length;
    if (failed) {
      console.error("Brevo bulk subscriber sync had failed contacts.", failed);
      return sendJson(res, 502, { error: `${failed} subscriber(s) could not be synced. Check Brevo contacts and retry.` });
    }
    return sendJson(res, 200, { synced: subscribers.length });
  }

  const campaignName = clean(body.campaign_name, 120);
  const subject = clean(body.subject, 180);
  const previewText = clean(body.preview_text, 180);
  const heading = clean(body.heading, 120);
  const bodyText = clean(body.body_text, 5000);
  const ctaLabel = clean(body.cta_label, 40);
  const ctaUrl = clean(body.cta_url, 500);
  if (!campaignName || !subject || !heading || !bodyText ||
      Boolean(ctaLabel) !== Boolean(ctaUrl) || !validHttpsUrl(ctaUrl)) {
    return sendJson(res, 400, { error: "Enter campaign name, subject, heading, message, and either both CTA fields or neither." });
  }

  let brevo;
  try {
    brevo = getBrevoConfig();
  } catch (error) {
    return sendJson(res, 503, { error: "Configure Brevo API, list ID, and verified sender in Vercel first." });
  }
  const subscribersResponse = await supabaseRequest(
    config,
    "newsletter_subscribers?select=email&is_active=eq.true&limit=1000"
  );
  if (!subscribersResponse.ok) return sendJson(res, 502, { error: "Subscriber count could not be checked." });
  const subscribers = await subscribersResponse.json();
  if (!subscribers.length) return sendJson(res, 400, { error: "There are no active newsletter subscribers to receive this campaign." });
  if (subscribers.length >= 1000) {
    return sendJson(res, 413, { error: "The campaign audience is limited to fewer than 1000 active subscribers for now." });
  }

  const logResponse = await supabaseRequest(config, "newsletter_campaigns", {
    method: "POST",
    body: {
      campaign_name: campaignName,
      subject,
      preview_text: previewText,
      heading,
      body_text: bodyText,
      cta_label: ctaLabel,
      cta_url: ctaUrl || null,
      status: "sending",
      recipient_count: subscribers.length
    },
    prefer: "return=representation"
  });
  if (!logResponse.ok) {
    console.error("Newsletter campaign log could not be created.", logResponse.status);
    return sendJson(res, 502, { error: "Campaign could not be recorded. Check the newsletter campaign migration." });
  }
  const logs = await logResponse.json();
  const log = logs[0];
  if (!log) return sendJson(res, 502, { error: "Campaign record was not returned." });

  try {
    const created = await brevoRequest(brevo, "emailCampaigns", {
      method: "POST",
      body: {
        name: campaignName,
        subject,
        previewText,
        sender: { name: brevo.fromName, email: brevo.fromEmail },
        recipients: { listIds: [brevo.listId] },
        htmlContent: campaignHtml(heading, bodyText, ctaLabel, ctaUrl),
        tag: "pose-clothing-newsletter"
      }
    });
    if (!created.ok || !Number.isInteger(created.payload.id)) {
      console.error("Brevo campaign creation failed.", created.status, created.payload.code || "");
      await updateCampaignLog(config, log.id, {
        status: "failed",
        error_message: `Brevo campaign creation failed (${created.status}).`
      });
      return sendJson(res, 502, { error: "Brevo could not create this campaign. Check the verified sender, list, and account status." });
    }

    const sent = await brevoRequest(brevo, `emailCampaigns/${created.payload.id}/sendNow`, { method: "POST" });
    if (!sent.ok) {
      console.error("Brevo campaign send request failed.", sent.status, sent.payload.code || "");
      await updateCampaignLog(config, log.id, {
        status: "failed",
        brevo_campaign_id: created.payload.id,
        error_message: `Brevo did not accept the send request (${sent.status}).`
      });
      return sendJson(res, 502, { error: "Brevo did not accept the campaign for sending. Check the account, sender verification, and email credits." });
    }

    await updateCampaignLog(config, log.id, {
      status: "sent",
      brevo_campaign_id: created.payload.id,
      sent_at: new Date().toISOString(),
      error_message: null
    });
    return sendJson(res, 200, {
      campaign_id: log.id,
      brevo_campaign_id: created.payload.id,
      recipient_count: subscribers.length,
      message: "Brevo accepted the campaign for sending."
    });
  } catch (error) {
    console.error("Newsletter campaign delivery failed.", error);
    await updateCampaignLog(config, log.id, {
      status: "failed",
      error_message: "The send status could not be confirmed. Check Brevo before retrying."
    });
    return sendJson(res, 502, { error: "The campaign send status could not be confirmed. Check Brevo campaign history before retrying." });
  }
};
