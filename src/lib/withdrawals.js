import { parseBillingMonth } from './billingMonth.js';
import { toCentavos } from './money.js';

export function isRolloverMarker(entry, month = entry.month) {
  return entry.month === month && Number(entry.amount) === 0 && entry.reason === `ROLLOVER_${month}`;
}

// The earliest finished month that still needs closing. Only months after the last
// closed one count: older gaps can predate rollovers, and closing them would
// deduct bills that are already reflected in savings.
export function oldestOpenMonth(bills, withdrawals, now = new Date()) {
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const activeMonths = new Map();
  let lastClosed = null;

  for (const entry of [...bills, ...withdrawals.filter(item => toCentavos(item.amount) !== 0)]) {
    const month = parseBillingMonth(entry.month);
    if (month && month < currentMonth) activeMonths.set(month.getTime(), entry.month);
  }
  for (const entry of withdrawals) {
    const month = isRolloverMarker(entry) && parseBillingMonth(entry.month);
    if (month && (!lastClosed || month > lastClosed)) lastClosed = month;
  }

  const open = [...activeMonths.keys()]
    .filter(time => lastClosed ? time > lastClosed.getTime() : time === previousMonth.getTime());
  return open.length ? activeMonths.get(Math.min(...open)) : null;
}

export function mergePendingWithdrawals(saved, pending) {
  const byId = new Map(saved.map(entry => [entry.id, entry]));
  const closedMonths = new Set(saved.filter(entry => isRolloverMarker(entry)).map(entry => entry.month));
  let pendingClosedCentavos = 0;
  for (const entry of pending) {
    if (byId.has(entry.id)) continue;
    byId.set(entry.id, entry);
    if (closedMonths.has(entry.month)) pendingClosedCentavos += toCentavos(entry.amount);
  }
  return { withdrawals: [...byId.values()], pendingClosedCentavos };
}

export function writeCashWithdrawal(client, entry) {
  return client.rpc('record_cash_withdrawal', {
    p_id: entry.id,
    p_month: entry.month,
    p_amount: entry.amount,
    p_reason: entry.reason,
    p_date: entry.date,
  }).abortSignal(AbortSignal.timeout(8000));
}
