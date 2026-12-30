import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBillingMonth } from '../src/lib/billingMonth.js';
import { createBillWriter } from '../src/lib/billWrites.js';
import { billTotals, isCreditCardChannel, summarizeMonth } from '../src/lib/money.js';
import { ensureUpcomingBills } from '../src/lib/recurringBills.js';
import { getRemainingMondays, parseDueDateLogic } from '../src/lib/utils.js';
import { oldestOpenMonth } from '../src/lib/withdrawals.js';

const ymd = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];

test('billing months work without the date parsing that Safari lacks', (t) => {
  const RealDate = Date;
  t.after(() => { globalThis.Date = RealDate; });
  // Safari: new Date('January 2027') is an Invalid Date.
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(typeof args[0] === 'string' && /^[a-z]+ \d{4}$/i.test(args[0]) ? [NaN] : args)); }
  };
  assert.ok(Number.isNaN(new Date('January 2027').getTime()));
  assert.deepEqual(ymd(parseDueDateLogic('12 - Current', 'January 2027')), [2027, 1, 12]);
  assert.deepEqual(ymd(parseDueDateLogic('5 - Next', 'December 2026')), [2027, 1, 5]);
  assert.deepEqual(ymd(parseDueDateLogic('31 - Current', 'February 2027')), [2027, 2, 28]);
  assert.equal(getRemainingMondays('January 2027', new RealDate(2026, 11, 29)), 4);
  for (const label of [null, '', 'garbage', 'Smarch 2027', 'January']) assert.equal(parseBillingMonth(label), null);
});

test('only credit card channels are left out of cash totals', () => {
  for (const channel of ['CC', 'cc', 'BPI CC', 'Auto CC', 'BPICC', 'CC-BDO', 'CC 1234']) assert.equal(isCreditCardChannel(channel), true, channel);
  for (const channel of ['BDO Account', 'savings account', 'Access', 'GCash', '', null, undefined]) assert.equal(isCreditCardChannel(channel), false, String(channel));
  const summary = summarizeMonth([
    { amount: 1000, status: 'Unpaid', channel: 'BDO Account' },
    { amount: 500, status: 'Paid', channel: 'GCash' },
    { amount: 9000, status: 'Unpaid', channel: 'BPI CC' },
  ], []);
  assert.equal(summary.billsThisMonth, 1500);
});

test('the list total leaves out credit card bills and says what is missing', () => {
  assert.deepEqual(billTotals([
    { amount: 0.1, status: 'Paid', channel: 'GCash' },
    { amount: '0.2', status: 'Unpaid', channel: 'BDO Account' },
    { amount: 9000, status: 'Unpaid', channel: 'BPI CC' },
    { amount: 0, status: 'Unpaid', channel: 'GCash' },
    { amount: null, status: 'Paid' },
  ]), { total: 0.3, count: 4, missingCount: 1, creditCardCount: 1 });
  assert.deepEqual(billTotals([]), { total: 0, count: 0, missingCount: 0, creditCardCount: 0 });
});

const template = { biller: 'BPI', statement_date: '20 - Previous', due_date: '10 - Current', channel: 'GCash' };

function billsTable(rows) {
  const query = { eq: () => query, then: (resolve) => resolve({ data: [...rows], error: null }) };
  return {
    from: () => ({
      async upsert(bills) { rows.push(...bills); return { error: null }; },
      select: () => query,
    }),
  };
}

test('a month that already started gets its missing bills', async () => {
  const rows = [];
  await ensureUpcomingBills(billsTable(rows), {
    userId: 'u', month: 'January 2027', recurringBills: [template, { ...template, biller: 'Meralco' }], existingBills: [], inProgress: true,
  });
  assert.deepEqual(rows.map((bill) => [bill.month, bill.biller, bill.amount]), [['January 2027', 'BPI', 0], ['January 2027', 'Meralco', 0]]);
});

test('an edited bill is not duplicated, and a second account with the same biller is still added', async () => {
  const edited = { ...template, id: 'edited', user_id: 'u', month: 'January 2027', due_date: '12 - Current', amount: 900, status: 'Paid' };
  const run = async (recurringBills) => {
    const rows = [edited];
    await ensureUpcomingBills(billsTable(rows), { userId: 'u', month: 'January 2027', recurringBills, existingBills: [edited], inProgress: true });
    return rows.length;
  };
  assert.equal(await run([template]), 1);
  assert.equal(await run([template, { ...template, channel: 'Maya' }]), 2);
  assert.equal(await run([{ ...template, due_date: '12 - Current' }, { ...template, channel: 'Maya' }]), 2);
});

const closed = (month) => ({ month, amount: 0, reason: `ROLLOVER_${month}` });
const spent = (month) => ({ month, amount: 50, reason: 'Cash' });
const january = new Date(2027, 0, 3);

test('the oldest finished month is closed first', () => {
  const bills = [{ month: 'December 2026' }, { month: 'November 2026' }, { month: 'October 2026' }, { month: 'January 2027' }];
  const markers = [closed('October 2026')];
  assert.equal(oldestOpenMonth(bills, markers, january), 'November 2026');
  markers.push(closed('November 2026'));
  assert.equal(oldestOpenMonth(bills, markers, january), 'December 2026');
  markers.push(closed('December 2026'));
  assert.equal(oldestOpenMonth(bills, markers, january), null);
  assert.equal(oldestOpenMonth([], [closed('October 2026'), spent('December 2026')], january), 'December 2026');
});

test('old history is never offered for closing', () => {
  const bills = [{ month: 'March 2025' }, { month: 'August 2026' }, { month: 'December 2026' }];
  assert.equal(oldestOpenMonth(bills, [], january), 'December 2026', 'no closed month on record: last month only');
  assert.equal(oldestOpenMonth(bills.slice(0, 2), [], january), null);
  assert.equal(oldestOpenMonth(bills, [closed('December 2026')], january), null, 'gaps before the last closed month are left alone');
  assert.equal(oldestOpenMonth(bills, [closed('January 2027')], january), null, 'current month closed early');
});

function writerFor(bill) {
  const store = new Map();
  const server = { online: true, status: 200, writes: [] };
  const client = {
    from: () => {
      let payload;
      let mustNotBeFinal;
      const query = {
        update(value) { payload = value; return query; },
        eq: () => query,
        or(filter) { mustNotBeFinal = filter.includes('is_final'); return query; },
        select: () => query,
        maybeSingle: () => query,
        async abortSignal() {
          await new Promise((resolve) => { setTimeout(resolve, server.writes.length ? 0 : 5); });
          server.writes.push(payload);
          if (server.status !== 200) return { data: null, error: { code: 'x' }, status: server.status };
          if (bill.status === 'Paid' || (mustNotBeFinal && bill.is_final)) return { data: null, error: null, status: 200 };
          Object.assign(bill, payload);
          return { data: { id: bill.id }, error: null, status: 200 };
        },
      };
      return query;
    },
  };
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, value); },
    removeItem: (key) => { store.delete(key); },
  };
  return { server, storage, writer: createBillWriter({ client, userId: 'u', storage, isOnline: () => server.online }) };
}

test('a correction is never overwritten by an older amount waiting to sync', async () => {
  const bill = { id: 'b', amount: 0, status: 'Unpaid' };
  const { server, writer } = writerFor(bill);
  server.status = 503;
  assert.equal(await writer.save('b', { amount: 100 }), 'queued');
  assert.equal(writer.pending().length, 1);
  server.status = 200;
  assert.equal(await writer.save('b', { amount: 200 }), 'saved');
  assert.deepEqual(writer.pending(), []);
  await writer.flush();
  assert.equal(bill.amount, 200);
});

test('marking a bill paid keeps an amount that was still waiting to sync', async () => {
  const bill = { id: 'b', amount: 0, status: 'Unpaid' };
  const { server, writer } = writerFor(bill);
  server.online = false;
  await writer.save('b', { amount: 750 });
  server.online = true;
  assert.equal(await writer.save('b', { status: 'Paid' }), 'saved');
  await writer.flush();
  assert.deepEqual(bill, { id: 'b', amount: 750, status: 'Paid' });
});

test('a bill finalized on another device can still be marked paid here', async () => {
  const bill = { id: 'b', amount: 0, status: 'Unpaid' };
  const { server, writer } = writerFor(bill);
  server.online = false;
  await writer.save('b', { amount: 750 });
  server.online = true;
  Object.assign(bill, { amount: 800, is_final: true });
  assert.equal(await writer.save('b', { status: 'Paid' }), 'saved');
  assert.deepEqual([bill.amount, bill.status, writer.pending().length], [800, 'Paid', 0]);
});

test('edits made during a sync reach the server in order', async () => {
  const bill = { id: 'b', amount: 0, status: 'Unpaid' };
  const { server, storage, writer } = writerFor(bill);
  storage.setItem('offline_bill_updates', JSON.stringify([{ billId: 'b', payload: { amount: 1 } }]));
  await Promise.all([writer.flush(), writer.save('b', { amount: 2 }), writer.save('b', { amount: 3 })]);
  assert.equal(bill.amount, 3);
  assert.deepEqual(server.writes.map((payload) => payload.amount), [2, 3], 'the replaced amount is never sent');
  assert.deepEqual(writer.pending(), []);
  assert.equal(storage.getItem('offline_bill_updates'), null);
});

test('other bills stay queued, and a refused edit is reported instead of queued', async () => {
  const bill = { id: 'b', amount: 0, status: 'Unpaid' };
  const { server, writer } = writerFor(bill);
  server.online = false;
  await writer.save('other', { amount: 5 });
  await writer.save('b', { amount: 6 });
  server.online = true;
  await writer.save('b', { amount: 7 });
  assert.deepEqual(writer.pending().map((update) => update.billId), ['other']);
  server.status = 403;
  assert.equal(await writer.save('b', { amount: 8 }), 'rejected');
  assert.equal(writer.pending().length, 1);
});
