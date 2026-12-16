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
 *   --mode <test|all|resend>  Send mode (default: test)
 *   --to <email>              Test recipient (default: bro.roth@hughroth.com)
 *   --emails <a,b,...>        Comma-separated emails (required for mode=resend)
 *   --emails-file <path>      File with emails (one per line or comma-separated)
 *   --force                   Force send even if already sent
 *   --token <token>           Admin token (or set NEWSLETTER_ADMIN_TOKEN env var)
 *   --host <url>              API host (default: https://hughroth.com)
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
 *
 *   # Resend to non-openers
 *   NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode resend --emails a@x.com,b@y.com
 *   NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode resend --emails-file nonopeners.txt
 */

import fs from 'node:fs';

const args = process.argv.slice(2);

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`
Newsletter Send Script

Usage:
  node scripts/send-newsletter.mjs <slug> [options]

Options:
  --mode <test|all|resend>  Send mode (default: test)
  --to <email>              Test recipient (default: bro.roth@hughroth.com)
  --emails <a,b,...>        Comma-separated emails (required for mode=resend)
  --emails-file <path>      File with emails (one per line or comma-separated)
  --force                   Force send even if already sent
  --token <token>           Admin token (or set NEWSLETTER_ADMIN_TOKEN env var)
  --host <url>              API host (default: https://hughroth.com)

Examples:
  # Test send
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august

  # Send to all
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode all

  # Resend to listed addresses (active subscribers only)
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode resend --emails a@x.com,b@y.com
  NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august --mode resend --emails-file nonopeners.txt
`);
  process.exit(0);
}

function getArg(name, defaultValue = null) {
  const index = args.indexOf(name);
  if (index === -1) return defaultValue;
  return args[index + 1] || defaultValue;
}

function parseEmailsList(text) {
  return String(text || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}

function collectEmails() {
  const fromArg = getArg('--emails');
  const fromFile = getArg('--emails-file');
  const list = [];

  if (fromArg) {
    list.push(...parseEmailsList(fromArg));
  }
  if (fromFile) {
    if (!fs.existsSync(fromFile)) {
      console.error(`Error: emails file not found: ${fromFile}`);
      process.exit(1);
    }
    list.push(...parseEmailsList(fs.readFileSync(fromFile, 'utf8')));
  }
  return list;
}

const slug = args.find(a => !a.startsWith('--'));
const mode = getArg('--mode', 'test');
const to = getArg('--to');
const force = args.includes('--force');
const token = getArg('--token') || process.env.NEWSLETTER_ADMIN_TOKEN;
const host = getArg('--host', 'https://hughroth.com');
const emails = collectEmails();

if (!slug) {
  console.error('Error: Newsletter slug is required');
  process.exit(1);
}

if (!token) {
  console.error('Error: Admin token is required (--token or NEWSLETTER_ADMIN_TOKEN env var)');
  process.exit(1);
}

if (!['test', 'all', 'resend'].includes(mode)) {
  console.error('Error: Mode must be "test", "all", or "resend"');
  process.exit(1);
}

if (mode === 'resend' && emails.length === 0) {
  console.error('Error: mode resend requires --emails and/or --emails-file');
  process.exit(1);
}

async function send() {
  const url = `${host}/api/newsletter/send`;
  const body = { slug, mode };
  if (to) body.to = to;
  if (force) body.force = true;
  if (mode === 'resend') body.emails = emails;

  console.log(`Sending newsletter: ${slug}`);
  console.log(`Mode: ${mode}`);
  if (to) console.log(`To: ${to}`);
  if (mode === 'resend') console.log(`Emails: ${emails.length}`);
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
    if (mode === 'resend') {
      console.log(`Requested: ${result.requested}`);
      console.log(`Sent: ${result.sent}`);
      console.log(`Skipped: ${result.skipped}`);
    } else {
      console.log(`Recipients: ${result.recipients}`);
    }
    console.log(`Resend IDs: ${result.resend_ids?.length || 0}`);
    
  } catch (err) {
    console.error('Request failed:', err.message);
    process.exit(1);
  }
}

send();
