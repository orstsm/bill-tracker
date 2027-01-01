import { useRef, useState } from 'react';
import { moneyDraft, parseMoneyInput } from '../lib/money';
import { NOTICE_OPTIONS, parseDueOn, REPEATS } from '../lib/reminders';

export default function ReminderSheet({ reminder, onClose, onSave, onDelete }) {
  const isNew = !reminder.id;
  const [title, setTitle] = useState(reminder.title || '');
  const [dueOn, setDueOn] = useState(reminder.due_on || '');
  const [repeats, setRepeats] = useState(reminder.repeats || 'none');
  const [noticeDays, setNoticeDays] = useState(reminder.notify_days_before ?? 3);
  const [amount, setAmount] = useState(() => reminder.amount == null ? '' : moneyDraft(reminder.amount));
  const [notes, setNotes] = useState(reminder.notes || '');
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const busyRef = useRef(false);
  const newId = useRef(null);

  const run = async (task) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErrorMessage('');
    try {
      await task();
      onClose();
    } catch (error) {
      setErrorMessage(error.message);
      setBusy(false);
    } finally {
      busyRef.current = false;
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!title.trim()) {
      setErrorMessage('Enter what you want to remember.');
      return;
    }
    if (!dueOn) {
      setErrorMessage('Choose a date. For something without a date, write a note.');
      return;
    }
    const parsedAmount = amount.trim() ? parseMoneyInput(amount) : null;
    if (amount.trim() && parsedAmount === null) {
      setErrorMessage('Enter a peso amount with up to two decimal places.');
      return;
    }
    // Keep the original day (the 31st, say) unless the date itself was changed.
    const anchorDay = dueOn === reminder.due_on ? reminder.anchor_day : null;
    run(() => {
      newId.current ??= reminder.id || crypto.randomUUID();
      return onSave({
        ...reminder,
        id: newId.current,
        title: title.trim(),
        notes: notes.trim(),
        amount: parsedAmount,
        due_on: dueOn,
        repeats,
        anchor_day: anchorDay ?? parseDueOn(dueOn).getDate(),
        notify_days_before: noticeDays,
      });
    });
  };

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="reminder-title" data-no-swipe>
        <div className="sheet-grabber" />
        <header className="sheet-header">
          <h2 id="reminder-title">{isNew ? 'New reminder' : 'Edit reminder'}</h2>
          <button className="sheet-cancel" type="button" disabled={busy} onClick={onClose}>Cancel</button>
        </header>
        <form className="sheet-body" onSubmit={handleSubmit}>
          <div>
            <label className="native-label" htmlFor="reminder-name">What do you want to remember?</label>
            <input id="reminder-name" className="native-input" required maxLength={80} value={title}
              onChange={(event) => setTitle(event.target.value)} placeholder="e.g. File quarterly tax" />
          </div>
          <div>
            <label className="native-label" htmlFor="reminder-date">Date</label>
            <input id="reminder-date" className="native-input" type="date" required value={dueOn}
              onChange={(event) => setDueOn(event.target.value)} />
          </div>
          {dueOn && (
            <>
              <div className="reminder-fields">
                <div>
                  <label className="native-label" htmlFor="reminder-notice">Notify me</label>
                  <select id="reminder-notice" className="native-input" value={noticeDays}
                    onChange={(event) => setNoticeDays(Number(event.target.value))}>
                    {NOTICE_OPTIONS.map(({ days, label }) => <option key={days} value={days}>{label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="native-label" htmlFor="reminder-repeats">Repeats</label>
                  <select id="reminder-repeats" className="native-input" value={repeats}
                    onChange={(event) => setRepeats(event.target.value)}>
                    {REPEATS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </div>
              </div>
              <p className="settings-status reminder-hint">Telegram reminds you daily from then until you mark it done.</p>
            </>
          )}
          <div>
            <label className="native-label" htmlFor="reminder-amount">Amount (optional)</label>
            <input id="reminder-amount" className="native-input" type="text" inputMode="decimal" value={amount}
              onChange={(event) => setAmount(event.target.value)} placeholder="e.g. RFID balance 450" />
          </div>
          <div>
            <label className="native-label" htmlFor="reminder-notes">Notes (optional)</label>
            <textarea id="reminder-notes" className="native-input" rows={2} maxLength={500} value={notes}
              onChange={(event) => setNotes(event.target.value)} />
          </div>
          {errorMessage && <p className="settings-editor-error" role="alert">{errorMessage}</p>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {!isNew && (
            <button className="action-button danger" type="button" disabled={busy}
              onClick={() => confirmingDelete ? run(() => onDelete(reminder)) : setConfirmingDelete(true)}>
              {confirmingDelete ? 'Tap again to delete' : 'Delete'}
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
