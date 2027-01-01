# Bill Tracker

One light app for bills, cash withdrawals, subscriptions, reminders, and notes. It installs on an iPhone from Safari, keeps working on a weak signal, and sends a Telegram message when something is due.

**Contents**

- Using the app: [Where things are](#where-things-are) · [How the money is counted](#how-the-money-is-counted) · [Closing a month](#closing-a-month) · [Telegram alerts](#telegram-alerts) · [When something looks wrong](#when-something-looks-wrong)
- Running the app: [Publishing an update](#publishing-an-update) · [Setting up from scratch](#setting-up-from-scratch) · [Database scripts](#database-scripts)
- Changing the code: [Rules to keep](#rules-to-keep) · [Where the code is](#where-the-code-is)

## Where things are

| Screen | What you do there |
| --- | --- |
| **Home** | See available cash, month outflows, projected cash, and unpaid bills. Tap a card for the details. Below the cards: this month's bills, upcoming bills, and subscriptions. |
| **Bills** | See what is overdue or due within 7 days, and manage billers. |
| **Notes** | Write notes. Switch to **Reminders** for anything with a date. |
| **Activity** | See cash withdrawals and the bills of earlier months. |
| **Settings** | Set the savings balance, monthly income, and weekly cash budget. Close the month. |

| To do this | Go to |
| --- | --- |
| Add a biller, a withdrawal, a reminder, or a note | **+** on Home |
| Add a subscription | Home → **Subscriptions** → **+ Add** |
| Enter a bill amount or mark it paid | Tap the bill |
| Undo Paid or change a final amount | Tap the bill → **Mark as unpaid** or **Change final amount** |
| Delete a withdrawal | Activity → open the month → **Delete**, then tap again |
| Remove a biller | Bills → **Manage Billers** → **Remove** |
| Write a note, such as an RFID balance | Notes → **+**. Tap **Done** to close it; it saves by itself. |
| Get a Telegram reminder on a date | Notes → **Reminders** → **+** |

**Without a connection** you can still see everything, enter bill amounts, mark bills paid, log withdrawals, and write notes. They sync when the connection is back. Everything else needs a connection.

## How the money is counted

- **Available cash** = savings balance + monthly income − bills − withdrawals. A finished month that is not closed yet is also subtracted, because savings do not include it.
- **Projected cash** = available cash − the weekly cash budget for every Monday left in the month.
- **Credit card bills** are listed but left out of the cash totals. A bill counts as one when its channel contains `CC`, such as `BPI CC`. Typing `Credit Card` is saved as `CC`.
- **New bills** are created from your billers: for the current month if they are missing, and for the next month from the 15th.
- **Unpaid bills** from an earlier month stay on Home and Bills until they are paid.

## Closing a month

Closing carries your available cash into savings and starts the next month. It **cannot be undone**.

1. Enter every bill amount and mark the paid bills.
2. Go to **Settings → Close and rollover → Review**. It opens in the last 7 days of the month. If a month ended without being closed, the app asks you when you open it.
3. Read the list of bills that are not paid yet. Closing marks them paid, stops their alerts, and saves a bill without an amount as ₱0.00.
4. Tap the green button to close.
5. Enter the new **Monthly income**. Closing resets it to zero.

If several months are open, the oldest one closes first. Amounts and withdrawals of a closed month can no longer change, because savings already include them. If one was wrong, adjust the **Savings balance**.

## Telegram alerts

A job runs once a day at 9 AM Philippine time. On Vercel's free plan it can arrive any time between 9 and 10 AM. It sends up to two messages:

1. **Bills and subscriptions:** unpaid bills that are overdue or due within 7 days, and subscriptions renewing within 5 days.
2. **Reminders:** each one from the day you chose in **Notify me**, every day until you mark it done.

There is no message when nothing is due. Marking the last unpaid bill of the month as paid also sends an "all paid" message right away.

These bills get **no** alert:

- Bills without an amount. This is on purpose; the app still lists them as due.
- Bills without a due day. **Manage Billers** marks those in red.

## When something looks wrong

| What you see | What to do |
| --- | --- |
| The app still looks old after an update | Open it for 30 seconds, close it fully, and open it again. |
| "Showing data saved on this device" | The signal is too weak. Your data is safe and refreshes by itself. |
| "Changes saved on this device. Sync pending." | Open the app with a good connection. It syncs by itself and the note disappears. |
| "Could not save: …" | The database refused that change. Enter it again, then tap **OK**. |
| "On this phone only, not synced yet" under a note | Open the app with a good connection. It syncs by itself. |
| "Notes over 500 characters stay on this phone only…", or "One step left" in Reminders | Run `migrate_reminders.sql` in Supabase. It is safe to run again. |
| No Telegram alert, but a bill is due | Check that the bill has an amount and a due day. Then follow the steps below. |

**If Telegram stays silent**

1. In Vercel, open the project → **Observability → Schedules → Cron Jobs → View Logs**. The free plan keeps logs for about one hour, so look shortly after 9 AM.
2. A `401` means `CRON_SECRET` is wrong. A `500` means a setting is missing, or Telegram or Supabase returned an error. The log line says which.
3. Correct the setting in **Settings → Environments → Production**, then redeploy. A changed setting only works after a new deployment.

## Publishing an update

1. Run the checks. All three must finish without errors.

   ```bash
   npm run lint && npm test && npm run build
   ```

2. Send the change to GitHub with **GitHub Desktop**:
   1. Choose **Branch → New Branch** and give it a short name.
   2. Write what changed in the **Summary** box and click **Commit**.
   3. Click **Publish branch**.
3. Click **Create Pull Request**. On the GitHub page that opens, create it and merge it into `main`. Vercel publishes `main` by itself.
4. Wait until Vercel shows **Ready**.
5. Open the app for 30 seconds, close it fully, and open it again.

If you use `git push` in a terminal and it asks for a password, your GitHub password will not work there. Press **Control + C** and use GitHub Desktop.

If the change came with a database script, run the script in Supabase **before** merging.

If an update breaks something, open **Deployments** in Vercel and roll back to the previous one. Your data is not affected.

## Setting up from scratch

You need free accounts on [Supabase](https://supabase.com), [Vercel](https://vercel.com), and [Telegram](https://telegram.org), and Node.js 22.12 or newer.

### 1. Supabase: the database

1. Create a project.
2. In the **SQL Editor**, run these three files one at a time, in this order:
   1. `supabase_setup.sql`
   2. `migrate_reliability.sql`
   3. `migrate_reminders.sql`
3. In **Authentication → Users**, add your own user, and copy its **UID**.
4. In **Authentication → Sign In / Providers**, turn off **Allow new users to sign up**.
5. In **Settings → API Keys**, copy the **publishable** key and the **secret** key.

### 2. Telegram: the bot

1. In Telegram, message `@BotFather`, send `/newbot`, and copy the bot token.
2. Send any message to your new bot.
3. Open `https://api.telegram.org/bot<token>/getUpdates` in a browser and copy the number after `"chat":{"id":`.

### 3. Vercel: the website

1. Import this repository as a new project.
2. In **Settings → Environments → Production**, add these seven:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Your Supabase project URL |
   | `VITE_SUPABASE_ANON_KEY` | The publishable key (`sb_publishable_…`) |
   | `SUPABASE_SERVICE_ROLE_KEY` | The secret key (`sb_secret_…`) |
   | `OWNER_USER_ID` | Your user's UID |
   | `CRON_SECRET` | A long random text that you make up |
   | `TELEGRAM_BOT_TOKEN` | The bot token |
   | `TELEGRAM_CHAT_ID` | Your chat number |

3. Deploy, and copy the address of the site.
4. Back in Supabase, open **Authentication → URL Configuration** and set **Site URL** to that address. The password reset email needs it.

> The secret key can read and change all data. Keep it only in Vercel. Never give it a name that starts with `VITE_`, because those values are visible to anyone who opens the site.
>
> Supabase retires its older keys, which start with `eyJ`, in early 2027. If you still use one, paste the new secret key over it in Vercel and redeploy. Vercel cannot show a saved key that has a lock icon, so when in doubt, replace it.

### 4. iPhone: install it

Open the address in Safari, tap **Share → Add to Home Screen**, and sign in from the new icon.

### 5. Your computer: only for changing the code

```bash
npm install
cp .env.example .env.local
npm run dev
```

Fill in the first two values in `.env.local`. The app then runs on your computer **with your real data**. The Telegram job runs only on Vercel.

## Database scripts

| File | Use |
| --- | --- |
| `supabase_setup.sql` | New database only. Step 1: tables and access rules. |
| `migrate_reliability.sql` | Step 2: month end, withdrawals, and adding billers. |
| `migrate_reminders.sql` | Step 3: reminders, notes of up to 10,000 characters, and the credit card rule. |
| `migrate_weekly_budget.sql` | **Old, do not run.** Already part of steps 1 and 2. |
| `production_optimization.sql` | **Old, do not run.** It deletes duplicate settings rows and adds a month-end function the app no longer uses. |
| `migrate.js` | **Old.** Imported the first data from CSV files. Running it again creates duplicates. |

An existing database needs only the steps it has not had yet. Steps 2 and 3 must run in this order. If step 2 stops because one account has two settings rows, nothing is changed: remove the wrong row, then run it again.

## Rules to keep

These protect the data and the alerts. Most of them have a test.

- **Telegram:** the bill alert goes first and on its own, so nothing else can block it. Send new kinds of alerts as separate messages. Compare the exact text before and after a change.
- **Due dates:** the app and the alerts both use `src/lib/dueDates.js`, so they always agree.
- **Alert time:** keep the schedule in `vercel.json` between 00:00 and 15:59 UTC. Outside those hours, the date on the server is not the date in the Philippines.
- **Credit cards:** the rule exists twice, in `src/lib/money.js` and in the database function `close_billing_month`. Change both together.
- **Bill edits:** always save through `src/lib/billWrites.js`, so an older edit never replaces a newer one.
- **Notes:** they are saved on the phone first (`src/lib/notes.js`), then in the database. A note is a row in `reminders` without a date, so it never reaches Telegram.
- **Screen height on iPhone:** `src/lib/viewport.js` puts the menu back at the bottom after typing. Text boxes need letters of at least 16px, or the iPhone zooms in.
- **Sign-in:** keep the storage key in `src/lib/supabase.js`, or everyone is signed out.
- **Month names:** read them with `src/lib/billingMonth.js`. Safari cannot read "January 2027" as a date.
- **Billy:** run only one animation at a time on each part of him. Safari on iPhone gets stuck otherwise.

## Where the code is

| Folder or file | Contents |
| --- | --- |
| `src/pages/Dashboard.jsx` | Loads and saves the data |
| `src/components/` | The screens and sheets |
| `src/lib/dashboardView.js` | Decides what each screen lists |
| `src/lib/` | Rules for money, dates, notes, syncing, and messages |
| `src/data/` | The biller and subscription catalogs |
| `api/cron.js` | The daily Telegram job |
| `api/telegram.js` | The "all paid" message |
| `tests/` | Automatic checks (`npm test`) |
| `logo/` | Original artwork, not published with the app |

Built with React, Vite, and Supabase, and hosted on Vercel.
