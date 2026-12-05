import { toCentavos } from './money.js';

export function isRolloverMarker(entry, month = entry.month) {
  return entry.month === month && Number(entry.amount) === 0 && entry.reason === `ROLLOVER_${month}`;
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
