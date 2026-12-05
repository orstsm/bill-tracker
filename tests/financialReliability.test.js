import test from 'node:test';
import assert from 'node:assert/strict';
import { cashPosition, formatMoney, moneyDraft, parseMoneyInput, resolveWeeklyBudget, summarizeMonth } from '../src/lib/money.js';
import { nextRenewal } from '../src/lib/subscriptionDates.js';
import { calculateProjectedCash, getBillingMonth, getRemainingMondays } from '../src/lib/utils.js';
import { isRolloverMarker, mergePendingWithdrawals } from '../src/lib/withdrawals.js';
import { readAllRows } from '../src/lib/dashboardQueries.js';

test('savings opens with two-place precision and accepts an intentional zero', () => {
  assert.equal(moneyDraft(0.1 + 0.2), '0.30');
  assert.equal(moneyDraft(500), '500');
  assert.equal(moneyDraft(-56.78999999999), '-56.79');
  assert.equal(formatMoney(500), '₱500.00');
  assert.equal(parseMoneyInput('0'), 0);
  assert.equal(parseMoneyInput(' ₱1,500.25 '), 1500.25);
  assert.equal(parseMoneyInput('.50'), 0.5);
  assert.equal(parseMoneyInput('-50'), null);
  assert.equal(parseMoneyInput('-50', { allowNegative: true }), -50);
});

test('invalid drafts cannot be partially parsed or saved', () => {
  for (const value of ['', ' ', '1e6', 'Infinity', '500.00.00', '500.005', '12,50', '500 pesos', '9999999999999999999']) {
    assert.equal(parseMoneyInput(value), null, value);
  }
});

test('weekly budget distinguishes missing values from an explicitly saved zero', () => {
  assert.equal(resolveWeeklyBudget(undefined, null), 5000);
  assert.equal(resolveWeeklyBudget(null, '0'), 0);
  assert.equal(resolveWeeklyBudget(0, '5000'), 0);
  assert.equal(resolveWeeklyBudget(null, '100.25'), 100.25);
  assert.equal(resolveWeeklyBudget('150.24999999999997', '100.25'), 150.25);
  assert.equal(resolveWeeklyBudget(-1, 'invalid'), 5000);
});

test('Home totals are exact in centavos and the final payment does not change available cash', () => {
  const settings = { income: '4000.20', savings: 1000.1 };
  const bills = [
    { amount: 1000.1, status: 'Unpaid' },
    { amount: 0.2, status: 'Paid' },
    { amount: 200, status: 'Unpaid', channel: 'Auto CC' },
  ];
  const withdrawals = [{ amount: '0.20' }, { amount: 0.1 }];
  const before = cashPosition(settings, summarizeMonth(bills, withdrawals));
  assert.deepEqual(before, { netPosition: 3999.70, totalOutflows: 1000.60, remainingThisMonth: 1000.1 });
  bills[0].status = 'Paid';
  const after = cashPosition(settings, summarizeMonth(bills, withdrawals));
  assert.equal(after.netPosition, before.netPosition);
  assert.equal(after.remainingThisMonth, 0);
  assert.equal(calculateProjectedCash(10.30, 3, 0.10), 10);
});

test('forecast counts the active month, including a month opened early', () => {
  const now = new Date(2026, 11, 28);
  assert.equal(getBillingMonth(1, now), 'January 2027');
  assert.equal(getRemainingMondays('December 2026', now), 1);
  assert.equal(getRemainingMondays('January 2027', now), 4);
  assert.equal(getRemainingMondays('November 2026', now), 0);
});

test('subscription renewal clamps in short months and restores the billing day', () => {
  const feb = nextRenewal('2026-01-31T14:00:00Z', 'Monthly');
  assert.deepEqual(feb, { renewalDate: '2026-02-28T14:00:00.000Z', anchorDay: 31 });
  assert.deepEqual(nextRenewal(feb.renewalDate, 'Monthly', feb.anchorDay), {
    renewalDate: '2026-03-31T14:00:00.000Z', anchorDay: 31,
  });
  assert.equal(nextRenewal('2024-02-29T00:00:00Z', 'Yearly').renewalDate, '2025-02-28T00:00:00.000Z');
  assert.equal(nextRenewal('2027-02-28T00:00:00Z', 'Yearly', 29).renewalDate, '2028-02-29T00:00:00.000Z');
});

test('pending withdrawals remain visible without double-counting a retried withdrawal', () => {
  const marker = { id: 'marker', month: 'November 2026', amount: 0, reason: 'ROLLOVER_November 2026' };
  const offline = { id: 'offline', month: marker.month, amount: 150.25 };
  const current = { id: 'current', month: 'December 2026', amount: 50 };
  assert.equal(isRolloverMarker(marker), true);
  assert.equal(isRolloverMarker({ ...marker, amount: 5 }), false);
  assert.deepEqual(mergePendingWithdrawals([marker, current], [offline, current]), {
    withdrawals: [marker, current, offline], pendingClosedCentavos: 15025,
  });
  assert.deepEqual(mergePendingWithdrawals([marker, current, offline], [offline]), {
    withdrawals: [marker, current, offline], pendingClosedCentavos: 0,
  });
});

test('dashboard reads all pages and propagates a later page failure', async () => {
  const items = Array.from({ length: 1050 }, (_, id) => ({ id }));
  const signal = new AbortController().signal;
  const request = () => ({
    range: (start, end) => ({
      abortSignal: async (receivedSignal) => {
        assert.equal(receivedSignal, signal);
        return { data: items.slice(start, end + 1) };
      },
    }),
  });
  assert.deepEqual(await readAllRows(request, signal), items);

  const error = new Error('The next page failed');
  await assert.rejects(() => readAllRows(() => ({
    range: (start) => ({ abortSignal: async () => start ? { error } : { data: items.slice(0, 500) } }),
  }), signal), error);
});
