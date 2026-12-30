import { parseBillingMonth } from './billingMonth.js';
import { toCentavos } from './money.js';
import { addRefused, isRefused } from './refusedChanges.js';

export function isRolloverMarker(entry, month = entry.month) {
  return entry.month === month && Number(entry.amount) === 0 && entry.reason === `ROLLOVER_${month}`;
}

// Finished months that still need closing, oldest first. Only months after the last
// closed one count: older gaps can predate rollovers, and closing them would
// deduct bills that are already reflected in savings.
export function openMonths(bills, withdrawals, now = new Date()) {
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

  return [...activeMonths.keys()]
    .filter(time => lastClosed ? time > lastClosed.getTime() : time === previousMonth.getTime())
    .sort((a, b) => a - b)
    .map(time => activeMonths.get(time));
}

export function oldestOpenMonth(bills, withdrawals, now = new Date()) {
  return openMonths(bills, withdrawals, now)[0] ?? null;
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

const LEGACY_QUEUE = 'offline_withdrawals';

export function createWithdrawalQueue({ client, userId, storage = localStorage, isOnline = () => navigator.onLine }) {
  const key = `offline_withdrawals_${userId}`;
  const read = () => JSON.parse(storage.getItem(key) || '[]');
  const write = (queue) => storage.setItem(key, JSON.stringify(queue));
  const drop = (id) => write(read().filter(entry => entry.id !== id));

  return {
    pending: read,
    add: (entry) => {
      const queue = read();
      if (!queue.some(item => item.id === entry.id)) write([...queue, entry]);
    },
    // True when the withdrawal had not reached the database yet.
    remove: (id) => {
      const isWaiting = read().some(entry => entry.id === id);
      if (isWaiting) drop(id);
      return isWaiting;
    },
    flush: async (isActive = () => true) => {
      const queue = JSON.parse(storage.getItem(key) || storage.getItem(LEGACY_QUEUE) || '[]')
        .filter(entry => !entry.user_id || entry.user_id === userId)
        .map(entry => ({
          ...entry,
          id: !entry.id || entry.id.startsWith('w_') ? crypto.randomUUID() : entry.id,
          date: entry.date || new Date().toISOString(),
        }));
      if (!queue.length) return;
      write(queue);
      storage.removeItem(LEGACY_QUEUE);
      if (!(await isOnline())) return;

      for (const entry of queue) {
        if (!isActive()) return;
        const { error, status } = await writeCashWithdrawal(client, entry);
        if (error && !isRefused(error, status)) {
          console.warn('Withdrawal is still pending sync', error.code);
          continue;
        }
        if (error) addRefused(storage, userId, entry);
        drop(entry.id);
      }
    },
  };
}

// A closed month is already part of the savings balance, so only withdrawals from
// open months can be deleted. Resolves to 'deleted', 'closed' or 'failed'.
export async function deleteCashWithdrawal(client, userId, entry) {
  const signal = AbortSignal.timeout(8000);
  const { data: markers, error: readError } = await client.from('withdrawals').select('id')
    .eq('user_id', userId).eq('month', entry.month).eq('reason', `ROLLOVER_${entry.month}`).abortSignal(signal);
  if (readError) return 'failed';
  if (markers.length) return 'closed';
  const { error } = await client.from('withdrawals').delete()
    .eq('id', entry.id).eq('user_id', userId).abortSignal(signal);
  return error ? 'failed' : 'deleted';
}
