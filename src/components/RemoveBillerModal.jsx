import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/auth';
import { formatMoney } from '../lib/money';
import { parseDueDate } from '../lib/dueDates';
import { unpaidBillsOf } from '../lib/recurringBills';
import { getCurrentMonthStr } from '../lib/utils';
import BillerLogo from './BillerLogo';

function RemoveBiller({ template, bills, onBack, onRemove }) {
  const [alsoBills, setAlsoBills] = useState(true);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    await onRemove(template, alsoBills ? bills.map(({ id }) => id) : []);
    setBusy(false);
  };

  return (
    <div className="sheet-body">
      <p className="settings-status">Remove <strong>{template.biller}</strong>? No new bills will be created for it. Paid bills stay in your history.</p>
      {bills.length > 0 && (
        <label className="remove-bills">
          <input type="checkbox" checked={alsoBills} disabled={busy} onChange={(event) => setAlsoBills(event.target.checked)} />
          <span>
            Also delete {bills.length === 1 ? 'its unpaid bill' : `its ${bills.length} unpaid bills`}
            <small>{bills.map((bill) => `${bill.month}, ${formatMoney(bill.amount)}`).join(' · ')}</small>
          </span>
        </label>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="action-button secondary" style={{ flex: 1 }} type="button" disabled={busy} onClick={onBack}>Keep it</button>
        <button className="action-button danger" style={{ flex: 1 }} type="button" disabled={busy} onClick={remove}>{busy ? 'Removing…' : 'Remove'}</button>
      </div>
    </div>
  );
}

export default function RemoveBillerModal({ bills, closedMonths, onClose, onDeleteBills, onBillerRemoved }) {
  const { user } = useAuth();
  const [billers, setBillers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [chosen, setChosen] = useState(null);

  const fetchBillers = useCallback(async () => {
    const { data, error } = await supabase.from('recurring_bills').select('*')
      .eq('user_id', user.id).order('biller', { ascending: true }).abortSignal(AbortSignal.timeout(8000));
    if (error) setErrorMessage('Could not load your billers. Check your connection and try again.');
    else setBillers(data);
    setLoading(false);
  }, [user.id]);

  useEffect(() => {
    fetchBillers();
  }, [fetchBillers]);

  const handleRemove = async (template, billIds) => {
    setErrorMessage('');
    const { error } = await supabase.from('recurring_bills').delete().eq('id', template.id).eq('user_id', user.id)
      .abortSignal(AbortSignal.timeout(8000));
    if (error) {
      console.error('Could not remove the biller', error);
      setErrorMessage(`Could not remove ${template.biller}. Check your connection and try again.`);
      return;
    }
    setBillers((current) => current.filter(({ id }) => id !== template.id));
    setChosen(null);
    if (billIds.length) await onDeleteBills(billIds);
    onBillerRemoved();
  };

  return (
    <div className="sheet-backdrop">
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="remove-biller-title" data-no-swipe>
        <div className="sheet-grabber" />
        <div className="sheet-header">
          <h2 id="remove-biller-title">Manage Billers</h2>
          <button onClick={onClose} className="sheet-cancel" type="button">Done</button>
        </div>
        {errorMessage && <p className="settings-editor-error" role="alert" style={{ marginBottom: 12 }}>{errorMessage}</p>}

        {loading ? (
          <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>Loading...</div>
        ) : chosen ? (
          <RemoveBiller
            template={chosen}
            bills={unpaidBillsOf(chosen, bills).filter((bill) => !closedMonths.has(bill.month))}
            onBack={() => setChosen(null)}
            onRemove={handleRemove}
          />
        ) : billers.length === 0 ? (
          !errorMessage && <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No recurring billers found.</div>
        ) : (
          <div className="biller-list">
            {billers.map((biller) => (
              <div key={biller.id}>
                <BillerLogo biller={biller.biller} size={28} />
                <span>
                  <strong>{biller.biller}</strong>
                  <small className={parseDueDate(biller.due_date, getCurrentMonthStr()) ? undefined : 'danger'}>
                    {parseDueDate(biller.due_date, getCurrentMonthStr()) ? `Due ${biller.due_date}` : 'No due day, so no alerts'}
                  </small>
                </span>
                <button className="action-button danger" type="button" onClick={() => setChosen(biller)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
