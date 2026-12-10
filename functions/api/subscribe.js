// Generate a random 32-byte hex token
function generateToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Simple email validation
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Rate limiting: simple per-IP check using KV or in-memory (for demo, we'll use D1)
async function checkRateLimit(env, ip) {
  if (!env.DB) return true;
  
  const oneMinuteAgo = new Date(Date.now() - 60000).toISOString();
  const result = await env.DB.prepare(`
    SELECT COUNT(*) as count FROM subscribers 
    WHERE created_at > ? AND source = 'site'
  `).bind(oneMinuteAgo).first();
  
  // Allow max 10 signups per minute globally (simple rate limit)
  return (result?.count || 0) < 10;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  
  // Check if newsletter system is enabled
  if (env.NEWSLETTER_ENABLED !== 'true') {
    return new Response(JSON.stringify({ 
      error: 'Newsletter system is currently unavailable',
      fallback: true 
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Service unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!env.RESEND_API_KEY) {
    return new Response(JSON.stringify({ error: 'Email service not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // Parse body (form or JSON)
    let data;
    const contentType = request.headers.get('content-type') || '';
    
    if (contentType.includes('application/json')) {
      data = await request.json();
    } else {
      const formData = await request.formData();
      data = Object.fromEntries(formData.entries());
    }

    const email = (data.email || data.EMAIL || '').trim().toLowerCase();
    const firstName = (data.first_name || data.FNAME || data.firstName || '').trim();
    
    // Honeypot check - if this hidden field is filled, it's a bot
    if (data.b_0d195388e607dce3844ecf1b8_b76b6737b6 || data.honeypot || data.website) {
      // Silently succeed for bots
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Validate email
    if (!email || !isValidEmail(email)) {
      return new Response(JSON.stringify({ error: 'Valid email address required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Rate limit check
    const clientIP = request.headers.get('cf-connecting-ip') || 'unknown';
    if (!(await checkRateLimit(env, clientIP))) {
      return new Response(JSON.stringify({ error: 'Too many requests. Please try again later.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Check if already subscribed
    const existing = await env.DB.prepare(`
      SELECT id, status, token FROM subscribers WHERE email = ?
    `).bind(email).first();

    if (existing) {
      if (existing.status === 'active') {
        // Already active - friendly success without re-sending
        return new Response(JSON.stringify({ 
          ok: true, 
          message: "You're already subscribed!" 
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      
      if (existing.status === 'unsubscribed') {
        // Re-subscribe: update to pending and send new confirmation
        const newToken = generateToken();
        await env.DB.prepare(`
          UPDATE subscribers 
          SET status = 'pending', token = ?, first_name = ?, unsubscribed_at = NULL
          WHERE id = ?
        `).bind(newToken, firstName || null, existing.id).run();
        
        await sendConfirmationEmail(env, email, firstName, newToken);
        
        return new Response(JSON.stringify({ 
          ok: true, 
          message: 'Please check your email to confirm your subscription.' 
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      
      // Pending - resend confirmation
      await sendConfirmationEmail(env, email, firstName, existing.token);
      
      return new Response(JSON.stringify({ 
        ok: true, 
        message: 'Please check your email to confirm your subscription.' 
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // New subscriber
    const token = generateToken();
    
    await env.DB.prepare(`
      INSERT INTO subscribers (email, first_name, status, source, token)
      VALUES (?, ?, 'pending', 'site', ?)
    `).bind(email, firstName || null, token).run();

    await sendConfirmationEmail(env, email, firstName, token);

    return new Response(JSON.stringify({ 
      ok: true, 
      message: 'Please check your email to confirm your subscription.' 
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Subscribe error:', error);
    return new Response(JSON.stringify({ error: 'An error occurred. Please try again.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

async function sendConfirmationEmail(env, email, firstName, token) {
  const confirmUrl = `https://hughroth.com/api/confirm?t=${token}`;
  const fromAddress = env.NEWSLETTER_FROM || 'Hugh Roth <newsletter@news.hughroth.com>';
  
  const greeting = firstName ? `Hi ${firstName},` : 'Hi there,';
  
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;font-family:Georgia,'Times New Roman',serif;background:#f5f5f5;">
  <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f5f5f5;padding:20px 0;">
    <tr>
      <td align="center">
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;width:100%;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background:#4a90a4;padding:30px;text-align:center;">
              <img src="https://hughroth.com/img/logo1.png" alt="Outreach Bible Project" width="120" style="max-width:120px;">
            </td>
          </tr>
          <tr>
            <td style="padding:40px 30px;">
              <h1 style="font-family:Lora,Georgia,serif;color:#333;margin:0 0 20px;font-size:24px;">Confirm Your Subscription</h1>
              <p style="color:#555;line-height:1.6;margin:0 0 20px;">${greeting}</p>
              <p style="color:#555;line-height:1.6;margin:0 0 30px;">Thank you for signing up to receive updates from the Outreach Bible Project! Please click the button below to confirm your subscription.</p>
              <table cellpadding="0" cellspacing="0" border="0" width="100%">
                <tr>
                  <td align="center">
                    <a href="${confirmUrl}" style="display:inline-block;background:#4a90a4;color:#ffffff;text-decoration:none;padding:14px 30px;border-radius:6px;font-weight:bold;font-size:16px;">Confirm Subscription</a>
                  </td>
                </tr>
              </table>
              <p style="color:#888;line-height:1.6;margin:30px 0 0;font-size:14px;">If you didn't sign up for this newsletter, you can safely ignore this email.</p>
            </td>
          </tr>
          <tr>
            <td style="background:#f9f9f9;padding:20px 30px;text-align:center;border-top:1px solid #eee;">
              <p style="color:#888;font-size:12px;margin:0;line-height:1.5;">
                Outreach Bible Project<br>
                A ministry of Alvin Missionary Baptist Church
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${greeting}

Thank you for signing up to receive updates from the Outreach Bible Project!

Please confirm your subscription by visiting:
${confirmUrl}

If you didn't sign up for this newsletter, you can safely ignore this email.

---
Outreach Bible Project
A ministry of Alvin Missionary Baptist Church`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [email],
      subject: 'Confirm your subscription to Hugh Roth Newsletter',
      html: html,
      text: text,
      reply_to: 'bro.roth@hughroth.com',
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    console.error('Resend error:', error);
    throw new Error('Failed to send confirmation email');
  }
}
