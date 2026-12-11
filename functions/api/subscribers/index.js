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

// GET /api/subscribers - List subscribers with optional status filter
export async function onRequestGet(context) {
  const { request, env } = context;

  if (!checkAuth(request, env)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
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
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10), 1000);
    const offset = parseInt(url.searchParams.get('offset') || '0', 10);

    // Get counts by status
    const counts = await env.DB.prepare(`
      SELECT status, COUNT(*) as count FROM subscribers GROUP BY status
    `).all();

    const statusCounts = {
      pending: 0,
      active: 0,
      unsubscribed: 0,
      bounced: 0,
      total: 0,
    };
    
    for (const row of counts.results) {
      statusCounts[row.status] = row.count;
      statusCounts.total += row.count;
    }

    // Get subscribers list
    let query = 'SELECT id, email, first_name, last_name, status, source, created_at, confirmed_at, unsubscribed_at FROM subscribers';
    const params = [];

    if (status && ['pending', 'active', 'unsubscribed', 'bounced'].includes(status)) {
      query += ' WHERE status = ?';
      params.push(status);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const subscribers = await env.DB.prepare(query).bind(...params).all();

    return new Response(JSON.stringify({
      counts: statusCounts,
      subscribers: subscribers.results,
      pagination: { limit, offset },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('List subscribers error:', error);
    return new Response(JSON.stringify({ error: 'Service error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
