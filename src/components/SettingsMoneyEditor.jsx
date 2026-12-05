import { useLayoutEffect, useRef, useState } from 'react';
import { moneyDraft, parseMoneyInput } from '../lib/money';
import { SETTINGS_FIELDS } from '../data/settingsFields';

export default function SettingsMoneyEditor({ field, amount, onCancel, onSave }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const savingRef = useRef(false);
  const [draft, setDraft] = useState(() => moneyDraft(amount));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { label } = SETTINGS_FIELDS[field];

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    inputRef.current.focus();
    inputRef.current.select();
    return () => dialog.close();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;

    const value = parseMoneyInput(draft, { allowNegative: field === 'savings' });
    if (value === null) {
      setError('Enter a peso amount with up to two decimal places.');
      inputRef.current.focus();
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(field, value);
      onCancel();
    } catch (cause) {
      setError(cause.message || 'Could not save this amount. Try again.');
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  return (
    <dialog
      className="settings-dialog"
      ref={dialogRef}
      aria-labelledby="settings-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!savingRef.current) onCancel();
      }}
    >
      <form onSubmit={submit} noValidate>
        <header className="settings-editor-header">
          <h2 id="settings-editor-title">Edit {label.toLowerCase()}</h2>
        </header>
        <label htmlFor="settings-editor-amount" className="native-label">Amount in pesos</label>
        <div className="settings-editor-input">
          <span aria-hidden="true">₱</span>
          <input
            id="settings-editor-amount"
            className="native-input"
            ref={inputRef}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={draft}
            readOnly={saving}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'settings-editor-error' : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setError('');
            }}
          />
        </div>
        {error && <p className="settings-editor-error" id="settings-editor-error" role="alert">{error}</p>}
        <div className="settings-editor-actions">
          <button className="settings-value" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </dialog>
  );
}
