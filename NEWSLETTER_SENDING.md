# Newsletter Sending System

This site includes a self-hosted newsletter subscription and sending system using [Resend](https://resend.com) for email delivery.

## Environment Variables (Secrets)

Configure these in Cloudflare Pages settings:

| Variable | Required | Description |
|----------|----------|-------------|
| `RESEND_API_KEY` | Yes | Your Resend API key (starts with `re_`) |
| `NEWSLETTER_ADMIN_TOKEN` | Yes | Secret token for admin API endpoints |
| `NEWSLETTER_FROM` | No | Sender address. Default: `Hugh Roth <newsletter@news.hughroth.com>` |
| `NEWSLETTER_ENABLED` | No | Set to `true` to enable native subscriptions. While disabled, forms fall back to Mailchimp. |
| `NEWSLETTER_POSTAL_ADDRESS` | No | Physical address for email footer. Default: `Alvin Missionary Baptist Church, Alvin, TX 77511` |

**Important:** Never commit these values to the repository.

## DNS Configuration

For Resend to send emails from your domain, add these DNS records (get exact values from Resend dashboard):

1. **SPF Record** - TXT record for email authentication
2. **DKIM Records** - Two TXT records for email signing
3. **Return-Path** - CNAME for bounce handling

See: https://resend.com/docs/dashboard/domains/introduction

## API Endpoints

### Public Endpoints

#### POST /api/subscribe
Subscribe a new email address. Activates immediately (no confirmation email).

```bash
curl -X POST https://hughroth.com/api/subscribe \
  -H "Content-Type: application/json" \
  -d '{"email": "user@example.com", "first_name": "John"}'
```

#### GET /api/confirm?t=TOKEN
Confirms a subscription from a legacy double opt-in email link. New signups are active immediately and do not need this. Redirects to `/confirmed?subscribed=1` (also `already`, `resubscribed`, `invalid`, or `error`).

#### GET /api/unsubscribe?t=TOKEN
Shows unsubscribe confirmation page.

#### POST /api/unsubscribe?t=TOKEN
Performs unsubscribe. Supports RFC 8058 one-click unsubscribe.

### Admin Endpoints

All admin endpoints require `Authorization: Bearer <NEWSLETTER_ADMIN_TOKEN>` header.

#### GET /api/subscribers
List subscribers with optional status filter.

```bash
curl https://hughroth.com/api/subscribers?status=active \
  -H "Authorization: Bearer YOUR_TOKEN"
```

#### POST /api/subscribers/import
Import subscribers from Mailchimp CSV export or JSON.

```bash
# From CSV file
curl -X POST https://hughroth.com/api/subscribers/import \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: text/csv" \
  --data-binary @mailchimp-export.csv

# From JSON
curl -X POST https://hughroth.com/api/subscribers/import \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '[{"email": "user@example.com", "first_name": "John"}]'
```

#### POST /api/newsletter/send
Send a newsletter to subscribers.

```bash
# Test send (to bro.roth@hughroth.com)
curl -X POST https://hughroth.com/api/newsletter/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "july-august", "mode": "test"}'

# Test to specific email
curl -X POST https://hughroth.com/api/newsletter/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "july-august", "mode": "test", "to": "someone@example.com"}'

# Send to all active subscribers
curl -X POST https://hughroth.com/api/newsletter/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "july-august", "mode": "all"}'

# Force re-send (if already sent)
curl -X POST https://hughroth.com/api/newsletter/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "july-august", "mode": "all", "force": true}'

# Resend the same template only to listed addresses that are still active
# (requires a prior mode=all send for this slug; one resend per slug unless force=true)
# Non-active / unknown addresses are skipped. Response includes {requested, sent, skipped}.
curl -X POST https://hughroth.com/api/newsletter/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "july-august", "mode": "resend", "emails": ["a@example.com", "b@example.com"]}'
```

CLI helper (`scripts/send-newsletter.mjs`):

```bash
# Resend via comma-separated list
NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august \
  --mode resend --emails a@example.com,b@example.com

# Resend via file (one email per line, or comma-separated)
NEWSLETTER_ADMIN_TOKEN=xxx node scripts/send-newsletter.mjs july-august \
  --mode resend --emails-file nonopeners.txt
```

## Database Schema

The system uses D1 (SQLite) with these tables:

### subscribers
| Column | Type | Description |
|--------|------|-------------|
| id | INTEGER | Primary key |
| email | TEXT | Email address (unique, case-insensitive) |
| first_name | TEXT | First name |
| last_name | TEXT | Last name |
| status | TEXT | pending, active, unsubscribed, bounced |
| source | TEXT | site, mailchimp-import |
| token | TEXT | 32-byte hex token for confirm/unsubscribe |
| created_at | TEXT | ISO timestamp |
| confirmed_at | TEXT | ISO timestamp |
| unsubscribed_at | TEXT | ISO timestamp |

### newsletter_sends
| Column | Type | Description |
|--------|------|-------------|
| id | INTEGER | Primary key |
| slug | TEXT | Newsletter slug |
| mode | TEXT | test, all, or resend |
| recipients | INTEGER | Number of recipients |
| sent_at | TEXT | ISO timestamp |
| resend_ids | TEXT | JSON array of Resend email IDs |

`mode` is constrained to `('test', 'all', 'resend')`. Partial unique indexes allow at most one `all` and one `resend` row per slug (override with `force: true`). `/api/init-db` and the send endpoint migrate older CHECK constraints idempotently so existing rows are preserved.

## Email Templates

The build script generates email-safe HTML and plain text files:

```
newsletters/email/
  july-august.html    # Email HTML template
  july-august.txt     # Plain text version
```

Templates include:
- 2-column table layout for image pairs (email-client compatible)
- Hugh's branding (logo, blue colors, Lora/serif fonts)
- View on web link
- Footer with postal address and unsubscribe link
- `{{UNSUBSCRIBE_URL}}` placeholder replaced per-recipient

## Workflow

1. **Create newsletter** in `content/newsletters/` (see NEWSLETTERS.md)
2. **Build** runs automatically on push, generating email templates
3. **Test send** to verify formatting
4. **Send to all** when ready
5. **Optional resend** to non-openers (or any listed active subscribers) with `mode: "resend"` and an `emails` array — same template, subject, preheader, and per-recipient unsubscribe headers as the original send

## Migration from Mailchimp

1. Export audience from Mailchimp (CSV format)
2. Import via admin API
3. Set `NEWSLETTER_ENABLED=true` to switch to native system
4. Mailchimp forms automatically fall back while disabled

## Troubleshooting

### /api/subscribe returns 503
- Check `NEWSLETTER_ENABLED` is set to `true`
- Check `RESEND_API_KEY` is configured

### Emails not delivering
- Verify DNS records in Resend dashboard
- Check Resend logs for delivery status
- Ensure domain is verified

### Template not found
- Run `node scripts/build-newsletters.mjs` to generate email templates
- Check `newsletters/email/<slug>.html` exists
