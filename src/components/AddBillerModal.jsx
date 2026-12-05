import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import BillerPicker from './BillerPicker';

export default function AddBillerModal({ onClose, onBillerAdded, billingMonth }) {
  const [biller, setBiller] = useState('');
  const [statementDate, setStatementDate] = useState('');
  const [dueDate, setDueDate] = useState('');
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
        p_due_date: dueDate,
        p_channel: channel,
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div>
              <label className="native-label">Statement Date</label>
              <input 
                className="native-input"
                placeholder="e.g. 15th"
                value={statementDate}
                onChange={e => setStatementDate(e.target.value)}
              />
            </div>
            <div>
              <label className="native-label">Due Date</label>
              <input 
                className="native-input"
                placeholder="e.g. 5th of Next Mo"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="native-label">Channel</label>
            <input 
              className="native-input"
              placeholder="e.g., GCash, Maya"
              value={channel}
              onChange={e => setChannel(e.target.value)}
            />
          </div>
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
