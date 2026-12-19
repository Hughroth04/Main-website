export async function onRequestPost(context) {
  const { request, env } = context;

  const corsHeaders = {
    'Access-Control-Allow-Origin': 'https://hughroth.com',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (!env.DB) {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const body = await request.json();
    const { linkType, page } = body;

    if (!linkType || !page) {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const allowedTypes = [
      'give',
      'newsletter_signup',
      'newsletter_pdf',
      'newsletter_latest',
      'newsletter_card',
      'newsletter_archive',
      'newsletter_prev',
      'newsletter_next',
      'devotional_card',
      'events',
      'invite_hugh',
      'youtube',
    ];
    if (!allowedTypes.includes(linkType)) {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const today = new Date().toISOString().split('T')[0];

    await env.DB.prepare(`
      INSERT INTO clicks (link_type, page, date, count)
      VALUES (?, ?, ?, 1)
      ON CONFLICT(link_type, page, date) DO UPDATE SET count = count + 1
    `).bind(linkType, page, today).run();

    return new Response(null, { status: 204, headers: corsHeaders });
  } catch (error) {
    console.error('Track error:', error);
    return new Response(null, { status: 204, headers: corsHeaders });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': 'https://hughroth.com',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
