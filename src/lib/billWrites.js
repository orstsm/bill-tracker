import { undoBill, writeUnpaidBill } from './dashboardQueries.js';
import { addRefused, isRefused } from './refusedChanges.js';

const LEGACY_KEY = 'offline_bill_updates';

const isRejected = (status) => status >= 400 && status < 500 && status !== 408 && status !== 429;

// Every bill edit goes through here, one at a time, so an older edit can never
// reach the database after a newer one.
export function createBillWriter({ client, userId, storage = localStorage, isOnline = () => navigator.onLine }) {
  const key = `offline_bill_updates_${userId}`;
  let lastTask = Promise.resolve();

  const inOrder = (task) => {
    const result = lastTask.then(task);
    lastTask = result.catch(() => {});
    return result;
  };
  const read = () => JSON.parse(storage.getItem(key) || '[]');
  const write = (queue) => storage.setItem(key, JSON.stringify(queue));

  const writeWithPending = async (billId, payload, older) => {
    const result = await writeUnpaidBill(client, userId, billId, Object.assign({}, ...older.map(update => update.payload), payload));
    if (result.error || result.data || !older.length) return result;
    // The waiting edit no longer applies (finalized elsewhere); the new one still might.
    return writeUnpaidBill(client, userId, billId, payload);
  };

  return {
    pending: read,

    // Resolves to 'saved', 'changed' (another device got there first), 'rejected' or 'queued'.
    save: (billId, payload) => inOrder(async () => {
      if (await isOnline()) {
        const older = read().filter(update => update.billId === billId);
        try {
          const { data, error, status } = await writeWithPending(billId, payload, older);
          if (!error) {
            if (older.length) write(read().filter(update => update.billId !== billId));
            return data ? 'saved' : 'changed';
          }
          if (isRejected(status)) return 'rejected';
        } catch (error) {
          console.warn('Live bill update failed; keeping it on this device', error);
        }
      }
      write([...read(), { billId, payload, mutationId: crypto.randomUUID() }]);
      return 'queued';
    }),

    // Takes back 'paid' or 'final'. Resolves to 'saved', 'changed', 'rejected' or 'offline'.
    undo: (billId, field) => inOrder(async () => {
      const isWaiting = read().some(update => update.billId === billId);
      if (isWaiting || !(await isOnline())) return 'offline';
      const { data, error } = await undoBill(client, userId, billId, field);
      if (error) return 'rejected';
      return data ? 'saved' : 'changed';
    }),

    flush: async (isActive = () => true) => {
      const waiting = await inOrder(() => {
        const queue = JSON.parse(storage.getItem(key) || storage.getItem(LEGACY_KEY) || '[]')
          .map(update => ({ ...update, mutationId: update.mutationId || crypto.randomUUID() }));
        if (queue.length) {
          write(queue);
          storage.removeItem(LEGACY_KEY);
        }
        return queue;
      });

      if (!waiting.length || !(await isOnline())) return;
      for (const { mutationId } of waiting) {
        if (!isActive()) return;
        const synced = await inOrder(async () => {
          // A newer live save may have replaced this edit while it was waiting.
          const update = read().find(item => item.mutationId === mutationId);
          if (!update) return true;
          const { error, status } = await writeUnpaidBill(client, userId, update.billId, update.payload);
          if (error && isRefused(error, status)) {
            addRefused(storage, userId, update);
          } else if (error) {
            console.warn('Bill update is still pending sync', error.code);
            return false;
          }
          write(read().filter(item => item.mutationId !== mutationId));
          return true;
        });
        if (!synced) return;
      }
    },
  };
}
