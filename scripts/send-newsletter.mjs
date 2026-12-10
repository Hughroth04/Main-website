#!/usr/bin/env node
/**
 * Newsletter Send Script
 * 
 * Helper script for sending newsletters via the API.
 * 
 * Usage:
 *   node scripts/send-newsletter.mjs <slug> [options]
 * 
 * Options:
 *   --mode <test|all>  Send mode (default: test)
 *   --to <email>       Test recipient (default: bro.roth@hughroth.com)
 *   --force            Force send even if already sent
 *   --token <token>    Admin token (or set NEWSLETTER_ADMIN_TOKEN env var)
 *   --host <url>       API host (default: https://hughroth.com)
 * 
 * Examples:
 *   # Test send
 *   NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august
 * 
 *   # Send to all
 *   NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode all
 * 
 *   # Test to specific email
 *   NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --to test@example.com
 */

const args = process.argv.slice(2);

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`
Newsletter Send Script

Usage:
  node scripts/send-newsletter.mjs <slug> [options]

Options:
  --mode <test|all>  Send mode (default: test)
  --to <email>       Test recipient (default: bro.roth@hughroth.com)
  --force            Force send even if already sent
  --token <token>    Admin token (or set NEWSLETTER_ADMIN_TOKEN env var)
  --host <url>       API host (default: https://hughroth.com)

Examples:
  # Test send
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august

  # Send to all
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode all
`);
  process.exit(0);
}

function getArg(name, defaultValue = null) {
  const index = args.indexOf(name);
  if (index === -1) return defaultValue;
  return args[index + 1] || defaultValue;
}

const slug = args.find(a => !a.startsWith('--'));
const mode = getArg('--mode', 'test');
const to = getArg('--to');
const force = args.includes('--force');
const token = getArg('--token') || process.env.NEWSLETTER_ADMIN_TOKEN;
const host = getArg('--host', 'https://hughroth.com');

if (!slug) {
  console.error('Error: Newsletter slug is required');
  process.exit(1);
}

if (!token) {
  console.error('Error: Admin token is required (--token or NEWSLETTER_ADMIN_TOKEN env var)');
  process.exit(1);
}

if (!['test', 'all'].includes(mode)) {
  console.error('Error: Mode must be "test" or "all"');
  process.exit(1);
}

async function send() {
  const url = `${host}/api/newsletter/send`;
  const body = { slug, mode };
  if (to) body.to = to;
  if (force) body.force = true;

  console.log(`Sending newsletter: ${slug}`);
  console.log(`Mode: ${mode}`);
  if (to) console.log(`To: ${to}`);
  if (force) console.log(`Force: true`);
  console.log('');

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error('Error:', result.error || 'Unknown error');
      if (result.sent) console.log(`Partial send: ${result.sent} emails sent`);
      process.exit(1);
    }

    console.log('Success!');
    console.log(`Recipients: ${result.recipients}`);
    console.log(`Resend IDs: ${result.resend_ids?.length || 0}`);
    
  } catch (err) {
    console.error('Request failed:', err.message);
    process.exit(1);
  }
}

send();
