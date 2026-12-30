# Bill Tracker — iOS redesign

A production-oriented React PWA for tracking monthly bills, withdrawals, subscriptions, and cash flow. This version preserves the original calculations, adds an editable weekly forecast setting, and presents the tracker in an iOS-style app shell.

## What changed

- Four compact, interactive financial cards on Home
- Expandable unpaid-bills summary on Bills that automatically folds on navigation or outside taps
- Internal Home tabs for This Month, Upcoming, and Subscriptions
- Labeled Home, Bills, Activity, and Settings navigation
- Full-surface page swiping with force-based settling and a synchronized tab indicator
- Independent scroll position for each top-level page
- Native-style grouped lists, controls, confirmation sheets, and dark mode
- Safe-area support, reduced-motion support, accessible buttons, and scalable text
- Standalone PWA configuration with valid app icons
- Lazy-loaded cash-flow chart for a smaller initial bundle
- Searchable Philippine biller and popular subscription catalogs, plus manual entries with initials logos
- Specific due-soon notices that name affected billers and subscriptions
- Keyboard-aware sheets that stay usable when the iPhone keyboard is open
- Clean dependency security audit

## Financial behavior preserved

- Available cash remains `monthly income + savings − bills − withdrawals`
- Bills paid by credit card stay out of cash-outflow totals. A channel counts as a credit card when it contains `CC` that is not followed by another letter (`BPI CC`, not `Savings Account`)
- Paid, final, recurring, and upcoming-bill behavior is unchanged
- Projected cash deducts the editable weekly cash budget for every remaining Monday in the active billing month (₱5,000 by default)
- Offline withdrawal and bill-update queues remain enabled
- Bills are created for the current month if they are missing, and for the next month from the 15th
- If several months are still open, rollover closes the oldest one first
- Month-end rollover previews the selected month's totals and closes it in one database transaction

## Setup

1. Copy `.env.example` to `.env.local`.
2. Add the Supabase project URL and anonymous key.
3. Run `npm install`.
4. Run `npm run dev` for development.
5. Run `npm run build` before deployment.

Initialize a new database with `supabase_setup.sql`, then run `migrate_reliability.sql` in the Supabase SQL editor.

For an existing database, apply `migrate_reliability.sql` before deploying this app version. It adds any missing forecast settings, the subscription billing day, and the database operations for rollover, withdrawals, and recurring biller creation. If an older database has duplicate settings rows for one account, reconcile their balances before retrying the migration. PostgreSQL rejects the migration and preserves the rows in that case.

Then, for both new and existing databases, run `migrate_reminders.sql` before deploying. It adds the reminders table and updates the credit card rule used by month-end rollover. Bills keep working without it, but the Reminders tab stays off.

## Reminders and notes

Reminders live under **Bills → Reminders**. A reminder with a date can repeat and can notify you up to two weeks ahead. One without a date is a note, such as an RFID balance.

The daily job in `api/cron.js` sends due reminders to Telegram as a separate message, after the bill alert. A problem with reminders never stops the bill alert. Adding or changing reminders needs a connection; the saved list stays readable offline.

## Deployment & Security Configuration

The application is deployed on Vercel as a single-user private financial dashboard.

### Environment Variables

Configure these in your Vercel Project Settings (and local `.env.local`):

```text
# Client & Supabase public configuration
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-publishable-key>

# Single-user server configuration (Vercel Serverless & Cron)
OWNER_USER_ID=<your-supabase-user-uuid>
CRON_SECRET=<your-random-32-char-cron-secret>
SUPABASE_SERVICE_ROLE_KEY=<your-supabase-service-role-key>

# Telegram notifications (optional - bot alerts for owner)
TELEGRAM_BOT_TOKEN=<your-telegram-bot-token>
TELEGRAM_CHAT_ID=<your-telegram-chat-id>
```

### Security Checklist for Production

1. **Disable Public Signups**: In Supabase Dashboard ➔ **Authentication** ➔ **Providers** ➔ **Email**, turn off **"Enable Sign Up"** so no unauthorized accounts can be registered.
2. **Authenticated Endpoints**:
   - `/api/cron` requires `Authorization: Bearer <CRON_SECRET>` (sent automatically by Vercel Cron) and strictly queries records owned by `OWNER_USER_ID`.
   - `/api/telegram` requires a valid Supabase JWT bearer token belonging to `OWNER_USER_ID`. Unauthenticated requests are rejected.

## Checks

```bash
npm run lint
npm test
npm run build
npm audit
```
