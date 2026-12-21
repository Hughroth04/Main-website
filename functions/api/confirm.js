export async function onRequestGet(context) {
  const { request, env } = context;
  
  if (!env.DB) {
    return new Response('Service unavailable', { status: 503 });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('t') || '';

  if (!token || token.length !== 64) {
    return redirectWithMessage(url.origin, 'invalid');
  }

  try {
    // Find subscriber by token
    const subscriber = await env.DB.prepare(`
      SELECT id, email, status FROM subscribers WHERE token = ?
    `).bind(token).first();

    if (!subscriber) {
      return redirectWithMessage(url.origin, 'invalid');
    }

    if (subscriber.status === 'active') {
      // Already confirmed
      return redirectWithMessage(url.origin, 'already');
    }

    if (subscriber.status === 'unsubscribed') {
      // Was unsubscribed, re-activate
      await env.DB.prepare(`
        UPDATE subscribers 
        SET status = 'active', confirmed_at = datetime('now'), unsubscribed_at = NULL
        WHERE id = ?
      `).bind(subscriber.id).run();
      
      return redirectWithMessage(url.origin, 'resubscribed');
    }

    // Mark as active
    await env.DB.prepare(`
      UPDATE subscribers 
      SET status = 'active', confirmed_at = datetime('now')
      WHERE id = ?
    `).bind(subscriber.id).run();

    return redirectWithMessage(url.origin, 'success');

  } catch (error) {
    console.error('Confirm error:', error);
    return redirectWithMessage(url.origin, 'error');
  }
}

function redirectWithMessage(origin, status) {
  const messages = {
    success: 'subscribed=1',
    already: 'subscribed=already',
    resubscribed: 'subscribed=resubscribed',
    invalid: 'subscribed=invalid',
    error: 'subscribed=error',
  };
  
  return Response.redirect(`${origin}/confirmed?${messages[status] || messages.error}`, 302);
}
