import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { parseMoneyInput } from '../lib/money';
import SubscriptionPicker from './SubscriptionPicker';

export default function AddSubModal({ onClose, onSubAdded }) {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [renewalDate, setRenewalDate] = useState('');
  const [cycle, setCycle] = useState('Monthly');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const saving = useRef(false);
  const subscriptionId = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving.current) return;
    setErrorMessage('');
    const numAmount = parseMoneyInput(amount);
    if (numAmount === null) {
      setErrorMessage('Enter a peso amount with up to two decimal places.');
      return;
    }
    if (!navigator.onLine) {
      setErrorMessage('Reconnect to add this subscription.');
      return;
    }
    saving.current = true;
    setLoading(true);

    try {
      subscriptionId.current ??= crypto.randomUUID();
      const payload = {
        id: subscriptionId.current,
        name,
        amount: numAmount,
        renewal_date: new Date(renewalDate).toISOString(),
        renewal_anchor_day: Number(renewalDate.split('-')[2]),
        cycle,
        status: 'Active',
        user_id: user.id
      };

      const { error } = await supabase.from('subscriptions')
        .upsert(payload, { onConflict: 'id', ignoreDuplicates: true })
        .abortSignal(AbortSignal.timeout(8000));
      if (error) throw error;

      if (onSubAdded) onSubAdded();
      onClose();
    } catch (error) {
      console.error("Error adding subscription:", error);
      setErrorMessage('Could not add the subscription. Check your connection and try again.');
    } finally {
      saving.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="sheet-backdrop">
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="add-sub-title" data-no-swipe>
        <div className="sheet-grabber" />
        <div className="sheet-header">
          <h2 id="add-sub-title">Add Subscription</h2>
          <button 
            onClick={onClose}
            className="sheet-cancel"
            disabled={loading}
          >
            Cancel
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="sheet-body">
          <SubscriptionPicker value={name} onChange={setName} />
          
          <div>
            <label className="native-label" htmlFor="subscription-amount">Amount</label>
            <input id="subscription-amount" required type="text" inputMode="decimal" className="native-input" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 1000.00" />
          </div>

          <div>
            <label className="native-label">Next Renewal Date</label>
            <input required type="date" className="native-input" value={renewalDate} onChange={e => setRenewalDate(e.target.value)} />
          </div>

          <div>
            <label className="native-label">Billing Cycle</label>
            <select className="native-input" value={cycle} onChange={e => setCycle(e.target.value)}>
              <option value="Monthly">Monthly</option>
              <option value="Yearly">Yearly</option>
            </select>
          </div>
          
          {errorMessage && <p className="settings-editor-error" role="alert">{errorMessage}</p>}
          <button type="submit" className="primary-button" disabled={loading} style={{ opacity: loading ? 0.7 : 1 }}>
            {loading ? 'Adding...' : 'Add Subscription'}
          </button>
        </form>
      </section>
    </div>
  );
}
