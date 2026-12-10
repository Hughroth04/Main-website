// GET: Show unsubscribe confirmation page
export async function onRequestGet(context) {
  const { request, env } = context;
  
  if (!env.DB) {
    return new Response('Service unavailable', { status: 503 });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('t') || '';

  if (!token || token.length !== 64) {
    return htmlResponse(invalidPage());
  }

  try {
    const subscriber = await env.DB.prepare(`
      SELECT id, email, status FROM subscribers WHERE token = ?
    `).bind(token).first();

    if (!subscriber) {
      return htmlResponse(invalidPage());
    }

    if (subscriber.status === 'unsubscribed') {
      return htmlResponse(alreadyUnsubscribedPage());
    }

    // Show confirmation page
    return htmlResponse(confirmPage(token, subscriber.email));

  } catch (error) {
    console.error('Unsubscribe GET error:', error);
    return htmlResponse(errorPage());
  }
}

// POST: Perform unsubscribe (supports RFC 8058 one-click)
export async function onRequestPost(context) {
  const { request, env } = context;
  
  if (!env.DB) {
    return new Response('Service unavailable', { status: 503 });
  }

  const url = new URL(request.url);
  let token = url.searchParams.get('t') || '';

  // RFC 8058 one-click: check for List-Unsubscribe=One-Click in body
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    try {
      const formData = await request.formData();
      // RFC 8058 sends List-Unsubscribe=One-Click
      const oneClick = formData.get('List-Unsubscribe');
      if (oneClick === 'One-Click' && !token) {
        // Token should be in the URL for one-click
        token = url.searchParams.get('t') || '';
      }
      // Also check if token is in form data
      if (!token) {
        token = formData.get('token') || '';
      }
    } catch (e) {
      // Ignore parse errors
    }
  }

  if (!token || token.length !== 64) {
    return htmlResponse(invalidPage());
  }

  try {
    const subscriber = await env.DB.prepare(`
      SELECT id, email, status FROM subscribers WHERE token = ?
    `).bind(token).first();

    if (!subscriber) {
      return htmlResponse(invalidPage());
    }

    if (subscriber.status === 'unsubscribed') {
      return htmlResponse(alreadyUnsubscribedPage());
    }

    // Perform unsubscribe
    await env.DB.prepare(`
      UPDATE subscribers 
      SET status = 'unsubscribed', unsubscribed_at = datetime('now')
      WHERE id = ?
    `).bind(subscriber.id).run();

    return htmlResponse(successPage(subscriber.email));

  } catch (error) {
    console.error('Unsubscribe POST error:', error);
    return htmlResponse(errorPage());
  }
}

function htmlResponse(html) {
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function pageWrapper(title, content) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} | Hugh Roth Newsletter</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: Georgia, 'Times New Roman', serif;
      background: #f5f5f5;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card {
      background: #fff;
      border-radius: 8px;
      padding: 40px;
      max-width: 500px;
      width: 100%;
      text-align: center;
      box-shadow: 0 2px 10px rgba(0,0,0,0.1);
    }
    .logo { max-width: 100px; margin-bottom: 20px; }
    h1 { color: #333; font-family: Lora, Georgia, serif; margin: 0 0 20px; font-size: 24px; }
    p { color: #555; line-height: 1.6; margin: 0 0 20px; }
    .email { color: #4682B4; font-weight: bold; }
    .btn {
      display: inline-block;
      background: #4682B4;
      color: #fff;
      text-decoration: none;
      padding: 12px 24px;
      border-radius: 6px;
      font-weight: bold;
      border: none;
      cursor: pointer;
      font-size: 16px;
      margin: 10px 5px;
    }
    .btn:hover { background: #36648B; }
    .btn-secondary {
      background: #888;
    }
    .btn-secondary:hover { background: #666; }
    .footer { margin-top: 30px; color: #888; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <img src="https://hughroth.com/img/logo1.png" alt="Outreach Bible Project" class="logo">
    ${content}
    <div class="footer">
      Outreach Bible Project<br>
      A ministry of Alvin Missionary Baptist Church
    </div>
  </div>
</body>
</html>`;
}

function confirmPage(token, email) {
  return pageWrapper('Unsubscribe', `
    <h1>Unsubscribe</h1>
    <p>Are you sure you want to unsubscribe <span class="email">${email}</span> from the Hugh Roth Newsletter?</p>
    <form method="POST" style="display:inline;">
      <input type="hidden" name="token" value="${token}">
      <button type="submit" class="btn">Yes, Unsubscribe</button>
    </form>
    <a href="https://hughroth.com/newsletters/" class="btn btn-secondary">Cancel</a>
  `);
}

function successPage(email) {
  return pageWrapper('Unsubscribed', `
    <h1>You've Been Unsubscribed</h1>
    <p><span class="email">${email}</span> has been removed from our mailing list.</p>
    <p>We're sorry to see you go! If you change your mind, you can always subscribe again.</p>
    <a href="https://hughroth.com/newsletters/" class="btn">Browse Newsletters</a>
  `);
}

function alreadyUnsubscribedPage() {
  return pageWrapper('Already Unsubscribed', `
    <h1>Already Unsubscribed</h1>
    <p>This email address is not currently subscribed to our newsletter.</p>
    <a href="https://hughroth.com/newsletters/" class="btn">Browse Newsletters</a>
  `);
}

function invalidPage() {
  return pageWrapper('Invalid Link', `
    <h1>Invalid Link</h1>
    <p>This unsubscribe link is invalid or has expired.</p>
    <p>If you need help, please contact us at <a href="mailto:bro.roth@hughroth.com">bro.roth@hughroth.com</a>.</p>
    <a href="https://hughroth.com/" class="btn">Go to Homepage</a>
  `);
}

function errorPage() {
  return pageWrapper('Error', `
    <h1>Something Went Wrong</h1>
    <p>We encountered an error processing your request. Please try again later.</p>
    <p>If the problem persists, contact us at <a href="mailto:bro.roth@hughroth.com">bro.roth@hughroth.com</a>.</p>
    <a href="https://hughroth.com/" class="btn">Go to Homepage</a>
  `);
}
