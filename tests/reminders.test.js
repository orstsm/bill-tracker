import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/cron.js';
import { buildReminderMessage } from '../src/lib/reminderMessage.js';
import { buildTelegramReminder } from '../src/lib/telegramReminders.js';
import { daysUntil, dueLabel, groupReminders, isReminderDue, nextDueOn } from '../src/lib/reminders.js';

const now = new Date(2026, 11, 29, 9);
const reminder = (overrides = {}) => ({
  id: 'r', title: 'File quarterly tax', notes: '', amount: null, due_on: '2027-01-01', repeats: 'none',
  anchor_day: null, notify_days_before: 3, completed_at: null, updated_at: '2026-12-01T00:00:00Z', ...overrides,
});

test('a reminder is due from its notice day until it is done', () => {
  assert.equal(daysUntil('2027-01-01', now), 3);
  assert.equal(isReminderDue(reminder(), now), true);
  assert.equal(isReminderDue(reminder({ due_on: '2027-01-02' }), now), false);
  assert.equal(isReminderDue(reminder({ due_on: '2026-12-20' }), now), true, 'overdue');
  assert.equal(isReminderDue(reminder({ completed_at: '2026-12-29' }), now), false);
  assert.equal(isReminderDue(reminder({ due_on: null }), now), false, 'notes never notify');
  assert.deepEqual([0, 1, 5, -1, -4].map(dueLabel), ['Today', 'Tomorrow', 'In 5 days', '1 day overdue', '4 days overdue']);
});

test('completing a repeating reminder moves it to the next future date', () => {
  const next = (due_on, repeats, anchor_day = null) => nextDueOn({ due_on, repeats, anchor_day }, now);
  assert.equal(next('2027-01-15', 'quarterly'), '2027-04-15');
  assert.equal(next('2026-12-29', 'weekly'), '2027-01-05');
  assert.equal(next('2026-05-15', 'quarterly'), '2027-02-15', 'missed dates are skipped');
  assert.equal(next('2027-01-31', 'monthly', 31), '2027-02-28');
  assert.equal(next('2027-02-28', 'monthly', 31), '2027-03-31');
  assert.equal(next('2028-02-29', 'yearly', 29), '2029-02-28');
  assert.equal(next('2027-01-15', 'none'), null);
  assert.equal(next(null, 'monthly'), null);
});

test('reminders are grouped for the list', () => {
  const groups = groupReminders([
    reminder({ id: 'later', due_on: '2027-03-01' }), reminder({ id: 'now' }), reminder({ id: 'late', due_on: '2026-12-01' }),
    reminder({ id: 'note', due_on: null }), reminder({ id: 'done', completed_at: '2026-12-28T00:00:00Z' }),
  ], now);
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, items.map((item) => item.id)])), {
    due: ['late', 'now'], upcoming: ['later'], notes: ['note'], done: ['done'],
  });
});

test('the Telegram text is clear, escaped, and always short enough to send', () => {
  const { message, count } = buildReminderMessage([
    reminder({ title: 'Tax <Q4> & VAT', notes: 'Form\n1701Q' }),
    reminder({ title: 'Top up RFID', amount: '450', due_on: '2026-12-28' }),
    reminder({ title: 'Not yet', due_on: '2027-02-01' }),
  ], now);
  assert.equal(count, 2);
  assert.equal(message, '📝 <b>2 Reminders</b>\n\n'
    + '• <b>Top up RFID</b>: ₱450.00\n  ↳ 🚨 <b>OVERDUE by 1 day</b>\n\n'
    + '• <b>Tax &lt;Q4&gt; &amp; VAT</b>\n  ↳ In 3 days (Jan 1)\n  ↳ <i>Form 1701Q</i>\n\n'
    + '<i>Mark these done in the Bill Tracker app.</i>');
  assert.equal(buildReminderMessage([], now).message, null);

  const long = buildReminderMessage(Array.from({ length: 60 }, () => reminder({ title: '&'.repeat(80), notes: '😀<'.repeat(250) })), now);
  assert.ok(long.message.length < 4096);
  assert.match(long.message, /…and \d+ more in the app\./);
});

const bill = {
  id: 'b', user_id: 'owner', biller: 'Meralco & Co', month: 'January 2020', due_date: '12 - Current', status: 'Unpaid', amount: 1234.5,
};
const ok = (body) => new Response(JSON.stringify(body), { status: 200 });

// Runs the real daily job against a fake network. `reminders` answers the reminders query.
async function runJob(t, { bills = [bill], reminders, telegram = () => ok({ ok: true }) }) {
  const keys = {
    CRON_SECRET: 'secret', VITE_SUPABASE_URL: 'https://job-test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key',
    OWNER_USER_ID: 'owner', TELEGRAM_BOT_TOKEN: 'token', TELEGRAM_CHAT_ID: 'chat',
  };
  const previous = { ...process.env };
  const realFetch = globalThis.fetch;
  t.mock.method(console, 'error', () => {});
  Object.assign(process.env, keys);
  const sent = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'api.telegram.org') {
      sent.push(JSON.parse(options.body));
      return telegram(sent.length);
    }
    assert.equal(url.searchParams.get('user_id'), 'eq.owner');
    if (url.pathname.endsWith('/bills')) return typeof bills === 'function' ? bills() : ok(bills);
    if (url.pathname.endsWith('/reminders')) {
      assert.equal(url.searchParams.get('completed_at'), 'is.null');
      return reminders();
    }
    return ok([]);
  };
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  try {
    await handler({ method: 'GET', headers: { authorization: 'Bearer secret' } }, res);
  } finally {
    globalThis.fetch = realFetch;
    for (const key of Object.keys(keys)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
  return { sent, code: res.code, body: res.body };
}

const billMessage = {
  chat_id: 'chat', parse_mode: 'HTML', text: buildTelegramReminder({ bills: [bill], subscriptions: [] }).message,
};
const due = () => ok([reminder({ due_on: '2020-01-01' })]);

test('reminders arrive as a second message and leave the bill alert exactly as it was', async (t) => {
  const { sent, code, body } = await runJob(t, { reminders: due });
  assert.equal(code, 200);
  assert.deepEqual(sent[0], billMessage);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /File quarterly tax/);
  assert.equal(body.message, 'Successfully sent Telegram alert for 1 bills and 0 subscriptions.');
});

test('the bill alert is still sent when reminders are missing, failing, or refused', async (t) => {
  const failures = {
    'table not created yet': { reminders: () => new Response('{"code":"PGRST205","message":"missing"}', { status: 404 }), code: 200 },
    'database error': { reminders: () => new Response('{"code":"XX000","message":"broken"}', { status: 400 }), code: 500 },
    'network failure': { reminders: () => { throw new TypeError('fetch failed'); }, code: 500 },
    'Telegram refuses the reminder': { reminders: due, telegram: (n) => n === 1 ? ok({}) : new Response('no', { status: 400 }), code: 500 },
  };
  for (const [name, { code, ...network }] of Object.entries(failures)) {
    const result = await runJob(t, network);
    assert.deepEqual(result.sent[0], billMessage, name);
    assert.equal(result.code, code, name);
    assert.match(result.body.message, /1 bills/, name);
  }
});

test('reminders are still sent when there are no bills or the bill check fails', async (t) => {
  const none = await runJob(t, { bills: [], reminders: due });
  assert.equal(none.sent.length, 1);
  assert.equal(none.code, 200);
  const broken = await runJob(t, { bills: () => new Response('{"code":"XX000","message":"broken"}', { status: 400 }), reminders: due });
  assert.match(broken.sent[0].text, /1 Reminder</);
  assert.equal(broken.code, 500);
  assert.equal(broken.body.error, 'broken');
});
