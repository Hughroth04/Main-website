function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const maxLen = Math.max(a.length, b.length);
  let result = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const aChar = i < a.length ? a.charCodeAt(i) : 0;
    const bChar = i < b.length ? b.charCodeAt(i) : 0;
    result |= aChar ^ bChar;
  }
  return result === 0;
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!env.STATS_TOKEN) {
    return new Response(JSON.stringify({ error: 'Service unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';

  if (!timingSafeEqual(token, env.STATS_TOKEN)) {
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
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS clicks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        link_type TEXT NOT NULL,
        page TEXT NOT NULL,
        date TEXT NOT NULL,
        count INTEGER DEFAULT 1,
        UNIQUE(link_type, page, date)
      )
    `).run();

    await env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_clicks_date ON clicks(date)
    `).run();

    await env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_clicks_type ON clicks(link_type)
    `).run();

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS invite_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT DEFAULT (datetime('now')),
        name TEXT NOT NULL,
        phone TEXT,
        email TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT,
        page TEXT
      )
    `).run();

    await env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_invite_requests_created_at ON invite_requests(created_at)
    `).run();

    // Newsletter subscribers table
    await env.DB.prepare(`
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

    await env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status)
    `).run();

    await env.DB.prepare(`
      CREATE INDEX IF NOT EXISTS idx_subscribers_token ON subscribers(token)
    `).run();

    // Newsletter sends table
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS newsletter_sends (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('test', 'all', 'resend')),
        recipients INTEGER NOT NULL DEFAULT 0,
        sent_at TEXT DEFAULT (datetime('now')),
        resend_ids TEXT
      )
    `).run();

    // Widen CHECK for existing DBs created before 'resend' was allowed (idempotent; preserves rows)
    const sendsSql = await env.DB.prepare(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'newsletter_sends'`
    ).first();
    if (sendsSql?.sql && !/\bresend\b/.test(sendsSql.sql)) {
      await env.DB.batch([
        env.DB.prepare(`
          CREATE TABLE newsletter_sends__migrate_resend (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            slug TEXT NOT NULL,
            mode TEXT NOT NULL CHECK(mode IN ('test', 'all', 'resend')),
            recipients INTEGER NOT NULL DEFAULT 0,
            sent_at TEXT DEFAULT (datetime('now')),
            resend_ids TEXT
          )
        `),
        env.DB.prepare(`
          INSERT INTO newsletter_sends__migrate_resend (id, slug, mode, recipients, sent_at, resend_ids)
          SELECT id, slug, mode, recipients, sent_at, resend_ids FROM newsletter_sends
        `),
        env.DB.prepare(`DROP TABLE newsletter_sends`),
        env.DB.prepare(`ALTER TABLE newsletter_sends__migrate_resend RENAME TO newsletter_sends`),
      ]);
    }

    // Unique constraint: mode 'all' / 'resend' can only succeed once per slug (unless force=true bypasses this in code)
    await env.DB.prepare(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_sends_slug_all 
      ON newsletter_sends(slug) WHERE mode = 'all'
    `).run();

    await env.DB.prepare(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_sends_slug_resend 
      ON newsletter_sends(slug) WHERE mode = 'resend'
    `).run();

    return new Response(JSON.stringify({ ok: true, message: 'Database initialized' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Init error:', error);
    return new Response(JSON.stringify({ error: 'Service error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
