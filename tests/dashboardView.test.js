import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardView } from '../src/lib/dashboardView.js';
import { parseDueDate } from '../src/lib/dueDates.js';
import { cashPosition, isCreditCardChannel, normalizeChannel } from '../src/lib/money.js';

const bill = (id, month, overrides = {}) => ({
  id, month, biller: id, due_date: '20 - Current', amount: 1000, status: 'Unpaid', channel: 'GCash', ...overrides,
});
const closed = (month) => ({ id: `closed ${month}`, month, amount: 0, reason: `ROLLOVER_${month}` });
const ids = (bills) => bills.map(({ id }) => id);
const settings = { income: 20000, savings: 10000 };
const cash = (view) => cashPosition(settings, view.summary, view.openMonthOutflows).netPosition;

test('a bill due in the first days of next month is due soon', () => {
  const now = new Date(2026, 11, 30, 9);
  const view = buildDashboardView({
    now,
    withdrawals: [closed('November 2026')],
    bills: [
      bill('paid', 'December 2026', { status: 'Paid' }),
      bill('rent', 'January 2027', { due_date: '2 - Current', amount: 15000 }),
      bill('no amount', 'January 2027', { due_date: '6 - Current', amount: 0 }),
      bill('later', 'January 2027', { due_date: '7 - Current' }),
    ],
  });
  assert.deepEqual(ids(view.dueBills), ['rent', 'no amount']);
  assert.deepEqual(view.urgencyMap, { rent: 'warn3', 'no amount': 'warn7' });
  assert.deepEqual(view.unpaidBills, [], 'the unpaid count stays about this month');
  assert.equal(view.summary.billsThisMonth, 1000);
});

test('unpaid bills from an open past month stay visible and keep reducing cash', () => {
  const now = new Date(2027, 0, 2, 9);
  const bills = [
    bill('rent', 'December 2026', { due_date: '30 - Current', amount: 15000 }),
    bill('water', 'December 2026', { due_date: '', amount: 0 }),
    bill('done', 'December 2026', { status: 'Paid', amount: 500 }),
    bill('internet', 'January 2027', { due_date: '25 - Current', amount: 1500 }),
  ];
  const open = buildDashboardView({ now, bills, withdrawals: [closed('November 2026'), { month: 'December 2026', amount: 200 }] });
  assert.deepEqual(ids(open.dueBills), ['rent']);
  assert.deepEqual(ids(open.unpaidBills), ['rent', 'internet', 'water']);
  assert.equal(open.unpaidAmount, 16500);
  assert.deepEqual(open.earlierMonths.map(({ month, bills: rows }) => [month, rows.length]), [['December 2026', 3]]);
  assert.deepEqual(open.openMonthOutflows, [{ month: 'December 2026', amount: 15700 }]);
  assert.equal(cash(open), 30000 - 15700 - 1500);

  // Closing moves December into savings; Available cash must not jump.
  const after = buildDashboardView({ now, bills: bills.map((row) => row.month === 'December 2026' ? { ...row, status: 'Paid' } : row), withdrawals: [closed('December 2026')] });
  assert.equal(cashPosition({ income: 0, savings: 30000 - 15700 }, after.summary, after.openMonthOutflows).netPosition, cash(open));
  assert.deepEqual([after.earlierMonths, after.dueBills], [[], []]);
});

test('a bill marked unpaid again after closing is shown, without being deducted twice', () => {
  const view = buildDashboardView({
    now: new Date(2026, 11, 29, 9),
    withdrawals: [closed('December 2026')],
    bills: [bill('card', 'December 2026', { due_date: '31 - Current' }), bill('next', 'January 2027')],
  });
  assert.deepEqual([view.appActiveMonth, view.earlyRolloverMonth], ['January 2027', 'December 2026']);
  assert.deepEqual([ids(view.dueBills), ids(view.unpaidBills), view.openMonthOutflows], [['card'], ['card', 'next'], []]);
  assert.deepEqual(view.earlierMonths, [], 'the closed month already has its own section');
});

test('old empty placeholders are not chased, but an old unpaid amount is', () => {
  const view = buildDashboardView({
    now: new Date(2026, 11, 10),
    withdrawals: [closed('November 2026')],
    bills: [bill('empty', 'March 2026', { amount: 0 }), bill('forgotten', 'April 2026'), bill('now', 'December 2026')],
  });
  assert.deepEqual(ids(view.dueBills), ['forgotten']);
  assert.deepEqual(view.earlierMonths.map(({ month }) => month), ['April 2026']);
  assert.deepEqual(Object.keys(view.historyMonths).sort(), ['April 2026', 'March 2026']);
});

test('an empty account builds an empty screen', () => {
  const view = buildDashboardView({ now: new Date(2026, 11, 10) });
  assert.deepEqual([view.allBills, view.currentBills, view.dueBills, view.summary.countTotal], [[], [], [], 0]);
});

test('due dates are read the way people write them', () => {
  const read = (text, month = 'January 2027') => parseDueDate(text, month)?.toDateString().slice(4) ?? null;
  assert.equal(read('15th'), 'Jan 15 2027');
  assert.equal(read('5th of Next Mo', 'December 2026'), 'Jan 05 2027');
  assert.equal(read('End of month', 'February 2027'), 'Feb 28 2027');
  assert.equal(read('Last day'), 'Jan 31 2027');
  assert.equal(read('End of next month'), 'Feb 28 2027');
  for (const text of ['1/15', '15/1', '01/15/2027', '2027-01-15', 'Jan 15']) assert.equal(read(text), 'Jan 15 2027', text);
  for (const text of ['', null, 'Any day', '0', 'Fifteenth']) assert.equal(read(text), null, String(text));
});

test('a credit card typed in words is saved the way the totals and month end expect', () => {
  assert.equal(normalizeChannel(' BPI Credit Card '), 'BPI CC');
  assert.equal(isCreditCardChannel(normalizeChannel('creditcard BDO')), true);
  assert.equal(normalizeChannel('Savings Account'), 'Savings Account');
});
