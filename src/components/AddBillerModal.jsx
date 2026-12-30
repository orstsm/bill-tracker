import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import BillerPicker from './BillerPicker';
import { isCreditCardChannel, normalizeChannel } from '../lib/money';

const DAYS = Array.from({ length: 30 }, (_, index) => String(index + 1));

export default function AddBillerModal({ onClose, onBillerAdded, billingMonth }) {
  const [biller, setBiller] = useState('');
  const [statementDate, setStatementDate] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [dueMonth, setDueMonth] = useState('Current');
  const [channel, setChannel] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const saving = useRef(false);
  const ids = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving.current) return;
    if (!biller.trim()) {
      setErrorMessage('Choose or enter a biller.');
      return;
    }
    if (!navigator.onLine) {
      setErrorMessage('Reconnect to add this biller.');
      return;
    }
    saving.current = true;
    setLoading(true);
    setErrorMessage('');

    try {
      ids.current ??= { p_template_id: crypto.randomUUID(), p_bill_id: crypto.randomUUID() };
      const { error } = await supabase.rpc('add_recurring_biller', {
        ...ids.current,
        p_month: billingMonth,
        p_biller: biller.trim(),
        p_statement_date: statementDate,
        p_due_date: dueDay === 'none' ? '' : `${dueDay} - ${dueMonth}`,
        p_channel: normalizeChannel(channel),
      }).abortSignal(AbortSignal.timeout(8000));
      if (error?.code === '40001') {
        setErrorMessage('The billing month closed on another device. Review the refreshed month and try again.');
        onBillerAdded?.();
        return;
      }
      if (error) throw error;

      if (onBillerAdded) onBillerAdded();
      onClose();
    } catch (error) {
      console.error("Error adding biller:", error);
      setErrorMessage(error.code === 'PGRST202'
        ? 'Adding billers needs the latest database update.'
        : 'Could not confirm the new biller. Try again.');
    } finally {
      saving.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="sheet-backdrop">
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="add-biller-title" data-no-swipe>
        <div className="sheet-grabber" />
        <div className="sheet-header">
          <h2 id="add-biller-title">Add Biller</h2>
          <button 
            onClick={onClose}
            className="sheet-cancel"
            disabled={loading}
          >
            Cancel
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="sheet-body">
          <BillerPicker value={biller} onChange={setBiller} />
          <div className="reminder-fields">
            <div>
              <label className="native-label" htmlFor="biller-due-day">Due day</label>
              <select id="biller-due-day" className="native-input" required value={dueDay} onChange={e => setDueDay(e.target.value)}>
                <option value="" disabled>Choose a day</option>
                {DAYS.map((day) => <option key={day} value={day}>{day}</option>)}
                <option value="31">End of month</option>
                <option value="none">No fixed day</option>
              </select>
            </div>
            <div>
              <label className="native-label" htmlFor="biller-due-month">Falls in</label>
              <select id="biller-due-month" className="native-input" value={dueMonth} disabled={dueDay === 'none'} onChange={e => setDueMonth(e.target.value)}>
                <option value="Current">Same month</option>
                <option value="Next">Next month</option>
              </select>
            </div>
          </div>
          {dueDay === 'none' && <p className="settings-status reminder-hint">Without a due day, you won’t get alerts for this bill.</p>}
          <div>
            <label className="native-label" htmlFor="biller-statement">Statement date (optional)</label>
            <input
              id="biller-statement"
              className="native-input"
              placeholder="e.g. 15th"
              value={statementDate}
              onChange={e => setStatementDate(e.target.value)}
            />
          </div>
          <div>
            <label className="native-label" htmlFor="biller-channel">Channel</label>
            <input
              id="biller-channel"
              className="native-input"
              placeholder="e.g., GCash, Maya, BPI CC"
              value={channel}
              onChange={e => setChannel(e.target.value)}
            />
          </div>
          {isCreditCardChannel(normalizeChannel(channel)) && <p className="settings-status reminder-hint">Credit card bill: saved as “{normalizeChannel(channel)}” and left out of your cash totals.</p>}
          {errorMessage && <p className="settings-editor-error" role="alert">{errorMessage}</p>}
          <button 
            type="submit" 
            disabled={loading}
            className="primary-button"
            style={{ opacity: loading ? 0.7 : 1 }}
          >
            {loading ? 'Adding...' : 'Add Biller'}
          </button>
        </form>
      </section>
    </div>
  );
}
