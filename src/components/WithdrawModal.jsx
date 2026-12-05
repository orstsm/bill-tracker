import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { getCurrentMonthStr } from '../lib/utils';
import { parseMoneyInput } from '../lib/money';
import { writeCashWithdrawal } from '../lib/withdrawals';

export default function WithdrawModal({ onClose, onWithdraw }) {
  const { user } = useAuth();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const submitting = useRef(false);
  const withdrawalId = useRef(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    const parsed = parseMoneyInput(amount);
    if (parsed === null || parsed <= 0) {
      setErrorMessage('Enter an amount greater than ₱0 with up to two decimal places.');
      return;
    }

    submitting.current = true;
    setLoading(true);
    setErrorMessage('');
    try {
      withdrawalId.current ??= crypto.randomUUID();
      const payload = {
        id: withdrawalId.current,
        month: getCurrentMonthStr(),
        amount: parsed,
        reason: reason.trim() || 'Cash',
        date: new Date().toISOString(),
        user_id: user.id,
      };
      let saved = false;
      if (navigator.onLine) {
        const { error, status } = await writeCashWithdrawal(supabase, payload);
        if (error && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          setErrorMessage(error.code === 'PGRST202'
            ? 'Withdrawals need the latest database update.'
            : 'Could not save the withdrawal. Check your session and try again.');
          return;
        }
        saved = !error;
      }
      if (!saved) {
        const queueKey = 'offline_withdrawals_' + user.id;
        const queue = JSON.parse(localStorage.getItem(queueKey) || '[]');
        if (!queue.some(entry => entry.id === payload.id)) queue.push(payload);
        localStorage.setItem(queueKey, JSON.stringify(queue));
      }
      onWithdraw?.();
      onClose();
    } catch (error) {
      console.error('Could not confirm the withdrawal', error);
      setErrorMessage('Could not confirm the withdrawal. Try again.');
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="sheet-backdrop">
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="withdraw-title" data-no-swipe>
        <div className="sheet-grabber" />
        <header className="sheet-header">
          <h2 id="withdraw-title">Cash withdrawal</h2>
          <button type="button" onClick={onClose} className="sheet-cancel" disabled={loading}>Cancel</button>
        </header>
        <form onSubmit={handleSubmit} className="sheet-body">
          <div>
            <label className="native-label" htmlFor="withdrawal-amount">Amount</label>
            <input id="withdrawal-amount" type="text" inputMode="decimal" required className="native-input"
              value={amount} readOnly={loading} onChange={(event) => setAmount(event.target.value)} placeholder="e.g. 5000" />
          </div>
          <div>
            <label className="native-label" htmlFor="withdrawal-purpose">Purpose</label>
            <input id="withdrawal-purpose" type="text" required className="native-input"
              value={reason} readOnly={loading} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Allowance" />
          </div>
          {errorMessage && <p className="settings-editor-error" role="alert">{errorMessage}</p>}
          <button type="submit" className="primary-button" disabled={loading}>
            {loading ? 'Logging…' : 'Log withdrawal'}
          </button>
        </form>
      </section>
    </div>
  );
}
