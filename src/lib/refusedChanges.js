// Changes the database will never accept. They leave the queue, so the changes
// behind them can sync, and wait here until the person has seen them.
const key = (userId) => `refused_changes_${userId}`;

// Only an answer from the database itself is final. A Wi-Fi login page can also
// say "forbidden" (no code), and PGRST codes can pass once the API reloads.
export const isRefused = (error, status) => (
  status >= 400 && status < 500 && ![401, 408, 429].includes(status)
  && Boolean(error?.code) && !error.code.startsWith('PGRST')
);

export function readRefused(storage, userId) {
  try {
    return JSON.parse(storage.getItem(key(userId)) || '[]');
  } catch {
    return [];
  }
}

export function addRefused(storage, userId, change) {
  storage.setItem(key(userId), JSON.stringify([...readRefused(storage, userId), change]));
}

export const clearRefused = (storage, userId) => storage.removeItem(key(userId));

export function describeRefused(changes, bills, formatMoney) {
  const names = changes.map(({ billId, payload, amount, reason }) => {
    if (!billId) return `${formatMoney(amount)} withdrawal (${reason})`;
    const biller = bills.find(({ id }) => id === billId)?.biller || 'A bill';
    return payload.status === 'Paid' ? `${biller} marked paid` : `${biller} ${formatMoney(payload.amount)}`;
  });
  return `Could not save: ${names.join(', ')}. Please enter ${names.length === 1 ? 'it' : 'them'} again.`;
}
