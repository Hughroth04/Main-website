function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let result = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    result |= (i < a.length ? a.charCodeAt(i) : 0) ^ (i < b.length ? b.charCodeAt(i) : 0);
  }
  return result === 0;
}

function checkAuth(request, env) {
  if (!env.NEWSLETTER_ADMIN_TOKEN) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  return timingSafeEqual(auth.slice(7), env.NEWSLETTER_ADMIN_TOKEN);
}

// Ensure required tables exist (idempotent)
async function ensureTables(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      first_name TEXT,
      last_name TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'unsubscribed', 'bounced')),
      source TEXT NOT NULL DEFAULT 'site' CHECK(source IN ('mailchimp-import', 'site')),
      token TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      confirmed_at TEXT,
      unsubscribed_at TEXT
    )
  `).run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS newsletter_sends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('test', 'all')),
      recipients INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT DEFAULT (datetime('now')),
      resend_ids TEXT
    )
  `).run();

  await db.prepare(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_sends_slug_all 
    ON newsletter_sends(slug) WHERE mode = 'all'
  `).run();
}

// POST /api/newsletter/send - Send newsletter to subscribers
export async function onRequestPost(context) {
  const { request, env } = context;

  if (!checkAuth(request, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Database not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!env.RESEND_API_KEY) {
    return new Response(JSON.stringify({ error: 'Resend API key not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // Ensure tables exist before any database operations
    await ensureTables(env.DB);

    const data = await request.json();
    const { slug, mode, to, force } = data;

    if (!slug) {
      return new Response(JSON.stringify({ error: 'slug is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!mode || !['test', 'all'].includes(mode)) {
      return new Response(JSON.stringify({ error: "mode must be 'test' or 'all'" }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Check if already sent (for mode='all')
    if (mode === 'all' && !force) {
      const existingSend = await env.DB.prepare(`
        SELECT id FROM newsletter_sends WHERE slug = ? AND mode = 'all'
      `).bind(slug).first();

      if (existingSend) {
        return new Response(JSON.stringify({ 
          error: 'Newsletter already sent to all subscribers. Use force=true to send again.' 
        }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Fetch email template from site assets
    const baseUrl = env.SITE_URL || 'https://hughroth.com';
    const htmlUrl = `${baseUrl}/newsletters/email/${slug}.html`;
    const txtUrl = `${baseUrl}/newsletters/email/${slug}.txt`;

    let htmlTemplate, textTemplate;

    try {
      // Try to fetch from ASSETS binding first (same-origin), fallback to fetch
      if (env.ASSETS) {
        const htmlRes = await env.ASSETS.fetch(new Request(htmlUrl));
        const txtRes = await env.ASSETS.fetch(new Request(txtUrl));
        
        if (!htmlRes.ok || !txtRes.ok) {
          throw new Error('Template not found in assets');
        }
        
        htmlTemplate = await htmlRes.text();
        textTemplate = await txtRes.text();
      } else {
        const [htmlRes, txtRes] = await Promise.all([
          fetch(htmlUrl),
          fetch(txtUrl),
        ]);

        if (!htmlRes.ok || !txtRes.ok) {
          return new Response(JSON.stringify({ 
            error: `Newsletter template not found for slug: ${slug}` 
          }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        htmlTemplate = await htmlRes.text();
        textTemplate = await txtRes.text();
      }
    } catch (fetchError) {
      return new Response(JSON.stringify({ 
        error: `Failed to fetch newsletter template: ${fetchError.message}` 
      }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Extract subject from HTML title
    const titleMatch = htmlTemplate.match(/<title>([^<]+)<\/title>/);
    const subject = titleMatch ? titleMatch[1] : `Newsletter: ${slug}`;

    const fromAddress = env.NEWSLETTER_FROM || 'Hugh Roth <newsletter@news.hughroth.com>';
    const postalAddress = env.NEWSLETTER_POSTAL_ADDRESS || 'Alvin Missionary Baptist Church, Alvin, TX 77511';

    // Get recipients
    let recipients = [];
    
    if (mode === 'test') {
      // Test mode: send to specified email or default test email
      const testEmail = to || 'bro.roth@hughroth.com';
      recipients = [{ email: testEmail, token: 'test-token-preview' }];
    } else {
      // All mode: get all active subscribers
      const result = await env.DB.prepare(`
        SELECT email, token, first_name FROM subscribers WHERE status = 'active'
      `).all();
      recipients = result.results;
    }

    if (recipients.length === 0) {
      return new Response(JSON.stringify({ 
        error: 'No recipients found',
        mode,
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Send emails in batches of 100
    const BATCH_SIZE = 100;
    const allResendIds = [];
    let totalSent = 0;

    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);
      
      const emails = batch.map(recipient => {
        const unsubscribeUrl = `https://hughroth.com/api/unsubscribe?t=${recipient.token}`;
        
        // Replace placeholder with actual unsubscribe URL
        const html = htmlTemplate.replace(/\{\{UNSUBSCRIBE_URL\}\}/g, unsubscribeUrl);
        const text = textTemplate.replace(/\{\{UNSUBSCRIBE_URL\}\}/g, unsubscribeUrl);
        
        return {
          from: fromAddress,
          to: [recipient.email],
          subject: subject,
          html: html,
          text: text,
          reply_to: 'bro.roth@hughroth.com',
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>, <mailto:bro.roth@hughroth.com?subject=unsubscribe>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        };
      });

      // Send batch
      const response = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(emails),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('Resend batch error:', errorText);
        
        // If we've already sent some, record partial send
        if (totalSent > 0) {
          await recordSend(env, slug, mode, totalSent, allResendIds);
        }
        
        return new Response(JSON.stringify({ 
          error: 'Failed to send some emails',
          sent: totalSent,
          failed_at_batch: Math.floor(i / BATCH_SIZE) + 1,
          resend_error: errorText,
        }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const result = await response.json();
      const ids = (result.data || []).map(d => d.id);
      allResendIds.push(...ids);
      totalSent += batch.length;
    }

    // Record successful send - never fail after emails are sent
    let recordError = null;
    try {
      await recordSend(env, slug, mode, totalSent, allResendIds);
    } catch (err) {
      console.error('Failed to record send (emails were sent successfully):', err);
      recordError = err.message;
    }

    return new Response(JSON.stringify({
      ok: true,
      slug,
      mode,
      recipients: totalSent,
      resend_ids: allResendIds,
      ...(recordError && { warning: `Emails sent but failed to record: ${recordError}` }),
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Send newsletter error:', error);
    return new Response(JSON.stringify({ error: 'Service error: ' + error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

async function recordSend(env, slug, mode, recipients, resendIds) {
  // For mode='all', need to handle the unique constraint
  if (mode === 'all') {
    // Delete existing record if force was used (we checked earlier)
    await env.DB.prepare(`
      DELETE FROM newsletter_sends WHERE slug = ? AND mode = 'all'
    `).bind(slug).run();
  }

  await env.DB.prepare(`
    INSERT INTO newsletter_sends (slug, mode, recipients, resend_ids)
    VALUES (?, ?, ?, ?)
  `).bind(slug, mode, recipients, JSON.stringify(resendIds)).run();
}
