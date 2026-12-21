const MAX_FIELD_LENGTH = 500;
const MAX_TOTAL_SIZE = 4000;
const VALID_REASONS = ['Ministry Presentation', 'Evangelism Training', 'Organize an Outreach', 'Other'];

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://hughroth.com',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sanitize(str) {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, MAX_FIELD_LENGTH);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Best-effort invite alert via Resend. Never throws — returns false on failure
 * so a temporary email issue cannot fail the form submission or D1 save.
 */
async function sendEmailNotification(env, data) {
  if (!env.RESEND_API_KEY) {
    console.error('Invite email skipped: RESEND_API_KEY not configured');
    return false;
  }

  const from = env.INVITE_FROM || env.NEWSLETTER_FROM || 'Hugh Roth Website <newsletter@news.hughroth.com>';
  const to = [env.INVITE_TO || 'bro.roth@hughroth.com'];
  const submitted = new Date().toISOString();
  const phone = data.phone || '(not provided)';
  const details = data.details || '(none)';
  const subject = `New Invite Hugh request: ${data.reason} from ${data.name}`;

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;font-family:Georgia,'Times New Roman',serif;background:#f5f5f5;">
  <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f5f5f5;padding:20px 0;">
    <tr>
      <td align="center">
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;width:100%;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background:#B2E0F0;padding:24px 30px;text-align:center;">
              <h1 style="font-family:Lora,Georgia,serif;color:#333;margin:0;font-size:22px;">New Invite Hugh Request</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:30px;">
              <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;width:120px;vertical-align:top;">Name</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;">${escapeHtml(data.name)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;vertical-align:top;">Email</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;"><a href="mailto:${escapeHtml(data.email)}" style="color:#4682B4;">${escapeHtml(data.email)}</a></td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;vertical-align:top;">Phone</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;">${escapeHtml(phone)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;vertical-align:top;">Reason</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;">${escapeHtml(data.reason)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;vertical-align:top;">Details</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;white-space:pre-wrap;">${escapeHtml(details)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#888;vertical-align:top;">Page</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;color:#333;vertical-align:top;">${escapeHtml(data.page)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;color:#888;vertical-align:top;">Submitted</td>
                  <td style="padding:10px 0;color:#333;vertical-align:top;">${escapeHtml(submitted)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    'New Invite Hugh Request',
    '',
    `Name: ${data.name}`,
    `Email: ${data.email}`,
    `Phone: ${phone}`,
    `Reason: ${data.reason}`,
    `Details: ${details}`,
    `Page: ${data.page}`,
    `Submitted: ${submitted}`,
  ].join('\n');

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to,
        reply_to: data.email,
        subject,
        html,
        text,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Invite Resend error:', response.status, errorText.slice(0, 300));
      return false;
    }

    return true;
  } catch (error) {
    console.error('Invite email notification failed (non-fatal):', error);
    return false;
  }
}

async function sendWebhookNotification(env, data) {
  if (!env.INVITE_NOTIFY_WEBHOOK) return;

  try {
    await fetch(env.INVITE_NOTIFY_WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: data.name,
        email: data.email,
        phone: data.phone || '(not provided)',
        reason: data.reason,
        details: data.details || '(none)',
        page: data.page,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch {
    // Fire and forget - don't fail the submission
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Service unavailable' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  const contentType = request.headers.get('content-type') || '';

  try {
    if (contentType.includes('application/json')) {
      const text = await request.text();
      if (text.length > MAX_TOTAL_SIZE) {
        return new Response(JSON.stringify({ error: 'Request too large' }), {
          status: 413,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      body = JSON.parse(text);
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await request.formData();
      body = Object.fromEntries(formData);
    } else {
      return new Response(JSON.stringify({ error: 'Unsupported content type' }), {
        status: 415,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (body.website) {
    return new Response(JSON.stringify({ error: 'Invalid submission' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const name = sanitize(body.name);
  const phone = sanitize(body.phone);
  const email = sanitize(body.email);
  const reason = sanitize(body.reason);
  const details = sanitize(body.details);
  const page = sanitize(body.page) || 'invite';

  if (!name) {
    return new Response(JSON.stringify({ error: 'Name is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!email || !isValidEmail(email)) {
    return new Response(JSON.stringify({ error: 'Valid email is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!reason || !VALID_REASONS.includes(reason)) {
    return new Response(JSON.stringify({ error: 'Valid reason is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const result = await env.DB.prepare(`
      INSERT INTO invite_requests (name, phone, email, reason, details, page)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(name, phone, email, reason, details, page).run();

    const id = result?.meta?.last_row_id ?? null;
    const notifyData = { name, phone, email, reason, details, page };

    // Await Resend so the response can report emailed status; failures are non-fatal.
    const emailed = await sendEmailNotification(env, notifyData);
    context.waitUntil(sendWebhookNotification(env, notifyData));

    return new Response(JSON.stringify({ ok: true, id, emailed }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Invite submission error:', error);
    return new Response(JSON.stringify({ error: 'Failed to save submission' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: corsHeaders,
  });
}
