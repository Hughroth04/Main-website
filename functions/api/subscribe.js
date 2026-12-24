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
        // Re-subscribe: activate immediately (no confirmation email)
        const newToken = generateToken();
        await env.DB.prepare(`
          UPDATE subscribers 
          SET status = 'active', token = ?, first_name = ?, confirmed_at = datetime('now'), unsubscribed_at = NULL
          WHERE id = ?
        `).bind(newToken, firstName || null, existing.id).run();
        
        return new Response(JSON.stringify({ 
          ok: true, 
          message: "You're subscribed! Thanks for signing up." 
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      
      // Pending (or other non-active): activate immediately, no confirmation email
      await env.DB.prepare(`
        UPDATE subscribers 
        SET status = 'active', first_name = COALESCE(?, first_name), confirmed_at = datetime('now')
        WHERE id = ?
      `).bind(firstName || null, existing.id).run();
      
      return new Response(JSON.stringify({ 
        ok: true, 
        message: "You're subscribed! Thanks for signing up." 
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // New subscriber: active immediately, no confirmation email
    const token = generateToken();
    
    await env.DB.prepare(`
      INSERT INTO subscribers (email, first_name, status, source, token, confirmed_at)
      VALUES (?, ?, 'active', 'site', ?, datetime('now'))
    `).bind(email, firstName || null, token).run();

    return new Response(JSON.stringify({ 
      ok: true, 
      message: "You're subscribed! Thanks for signing up." 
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
