export async function onRequestGet(context) {
  const { request, env } = context;
  
  if (!env.DB) {
    return new Response('Service unavailable', { status: 503 });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('t') || '';

  if (!token || token.length !== 64) {
    return redirectWithMessage('invalid');
  }

  try {
    // Find subscriber by token
    const subscriber = await env.DB.prepare(`
      SELECT id, email, status FROM subscribers WHERE token = ?
    `).bind(token).first();

    if (!subscriber) {
      return redirectWithMessage('invalid');
    }

    if (subscriber.status === 'active') {
      // Already confirmed
      return redirectWithMessage('already');
    }

    if (subscriber.status === 'unsubscribed') {
      // Was unsubscribed, re-activate
      await env.DB.prepare(`
        UPDATE subscribers 
        SET status = 'active', confirmed_at = datetime('now'), unsubscribed_at = NULL
        WHERE id = ?
      `).bind(subscriber.id).run();
      
      return redirectWithMessage('resubscribed');
    }

    // Mark as active
    await env.DB.prepare(`
      UPDATE subscribers 
      SET status = 'active', confirmed_at = datetime('now')
      WHERE id = ?
    `).bind(subscriber.id).run();

    return redirectWithMessage('success');

  } catch (error) {
    console.error('Confirm error:', error);
    return redirectWithMessage('error');
  }
}

function redirectWithMessage(status) {
  const messages = {
    success: 'subscribed=1',
    already: 'subscribed=already',
    resubscribed: 'subscribed=resubscribed',
    invalid: 'subscribed=invalid',
    error: 'subscribed=error',
  };
  
  return Response.redirect(`https://hughroth.com/newsletters/?${messages[status] || messages.error}`, 302);
}
