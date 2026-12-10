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

function generateToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Parse Mailchimp CSV export
function parseCSV(csvText) {
  const lines = csvText.trim().split('\n');
  if (lines.length < 2) return [];
  
  // Parse header row
  const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().trim());
  
  const emailIdx = headers.findIndex(h => h === 'email address' || h === 'email');
  const firstNameIdx = headers.findIndex(h => h === 'first name' || h === 'fname');
  const lastNameIdx = headers.findIndex(h => h === 'last name' || h === 'lname');
  const statusIdx = headers.findIndex(h => h === 'member rating' || h === 'status');
  
  if (emailIdx === -1) return [];
  
  const subscribers = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const email = (values[emailIdx] || '').trim().toLowerCase();
    
    if (!email || !isValidEmail(email)) continue;
    
    // Skip unsubscribed/cleaned members from Mailchimp
    const status = (values[statusIdx] || '').toLowerCase();
    if (status === 'unsubscribed' || status === 'cleaned' || status === 'archived') {
      continue;
    }
    
    subscribers.push({
      email,
      first_name: values[firstNameIdx] || null,
      last_name: values[lastNameIdx] || null,
    });
  }
  
  return subscribers;
}

// Simple CSV line parser (handles quoted fields)
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  
  return result;
}

// POST /api/subscribers/import - Import subscribers from Mailchimp CSV or JSON
export async function onRequestPost(context) {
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
    const contentType = request.headers.get('content-type') || '';
    let subscribers = [];

    if (contentType.includes('application/json')) {
      const data = await request.json();
      
      // Accept array directly or { subscribers: [...] }
      const list = Array.isArray(data) ? data : data.subscribers;
      
      if (!Array.isArray(list)) {
        return new Response(JSON.stringify({ error: 'Expected JSON array of subscribers' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      
      subscribers = list.filter(s => s.email && isValidEmail(s.email.toLowerCase())).map(s => ({
        email: s.email.toLowerCase().trim(),
        first_name: s.first_name || s.firstName || s.FNAME || null,
        last_name: s.last_name || s.lastName || s.LNAME || null,
      }));
      
    } else if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
      const csvText = await request.text();
      subscribers = parseCSV(csvText);
      
    } else {
      // Try to auto-detect format
      const text = await request.text();
      const trimmed = text.trim();
      
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        // JSON
        const data = JSON.parse(trimmed);
        const list = Array.isArray(data) ? data : data.subscribers;
        subscribers = (list || []).filter(s => s.email && isValidEmail(s.email.toLowerCase())).map(s => ({
          email: s.email.toLowerCase().trim(),
          first_name: s.first_name || s.firstName || null,
          last_name: s.last_name || s.lastName || null,
        }));
      } else {
        // CSV
        subscribers = parseCSV(trimmed);
      }
    }

    if (subscribers.length === 0) {
      return new Response(JSON.stringify({ error: 'No valid subscribers found in import data' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Import subscribers
    let imported = 0;
    let skipped = 0;
    let updated = 0;

    for (const sub of subscribers) {
      const token = generateToken();
      
      try {
        // Try to insert; if exists, check if we should update
        const existing = await env.DB.prepare(`
          SELECT id, status FROM subscribers WHERE email = ?
        `).bind(sub.email).first();
        
        if (existing) {
          if (existing.status === 'active') {
            // Already active, skip
            skipped++;
          } else {
            // Update to active (re-import)
            await env.DB.prepare(`
              UPDATE subscribers 
              SET status = 'active', 
                  first_name = COALESCE(?, first_name),
                  last_name = COALESCE(?, last_name),
                  source = 'mailchimp-import',
                  confirmed_at = COALESCE(confirmed_at, datetime('now'))
              WHERE id = ?
            `).bind(sub.first_name, sub.last_name, existing.id).run();
            updated++;
          }
        } else {
          // New subscriber
          await env.DB.prepare(`
            INSERT INTO subscribers (email, first_name, last_name, status, source, token, confirmed_at)
            VALUES (?, ?, ?, 'active', 'mailchimp-import', ?, datetime('now'))
          `).bind(sub.email, sub.first_name, sub.last_name, token).run();
          imported++;
        }
      } catch (e) {
        // Duplicate or other error, skip
        skipped++;
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      imported,
      updated,
      skipped,
      total: subscribers.length,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Import error:', error);
    return new Response(JSON.stringify({ error: 'Service error: ' + error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
