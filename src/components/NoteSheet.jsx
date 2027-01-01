import { useEffect, useRef, useState } from 'react';
import { moneyDraft, parseMoneyInput } from '../lib/money';
import { NOTE_LIMIT, splitNote, TITLE_LIMIT } from '../lib/notes';
import ConfirmButton from './ConfirmButton';

const draftOf = (note) => ({
  title: note.title || '',
  text: note.notes || '',
  amount: note.amount == null ? '' : moneyDraft(note.amount),
});

// There is no Save button to forget: closing the note saves it, and so does
// switching to another app, because an iPhone may close this one meanwhile.
export default function NoteSheet({ note, onClose, onSave, onDelete }) {
  const isNew = !note.id;
  const [draft, setDraft] = useState(() => draftOf(note));
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const keptRef = useRef({ note, draft });
  const change = (field) => (event) => setDraft({ ...draft, [field]: event.target.value });

  const keep = () => {
    const kept = keptRef.current;
    if (Object.keys(draft).every((field) => draft[field] === kept.draft[field])) return;
    const { title, notes } = splitNote(draft.title, draft.text);
    const amount = draft.amount.trim() ? parseMoneyInput(draft.amount) : null;
    if (draft.amount.trim() && amount === null) throw new Error('Enter a peso amount with up to two decimal places.');
    if (!title && amount === null && !kept.note.id) return;
    const next = {
      due_on: null,
      repeats: 'none',
      completed_at: null,
      ...kept.note,
      id: kept.note.id || crypto.randomUUID(),
      title: title || 'Untitled note',
      notes,
      amount,
    };
    onSave(next);
    keptRef.current = { note: next, draft };
  };

  const close = () => {
    try {
      keep();
      onClose();
    } catch (error) {
      setErrorMessage(error.message);
    }
  };

  const keepRef = useRef(keep);
  useEffect(() => { keepRef.current = keep; });
  useEffect(() => {
    const keepWhenHidden = () => {
      if (!document.hidden) return;
      try {
        keepRef.current();
      } catch (error) {
        setErrorMessage(error.message);
      }
    };
    document.addEventListener('visibilitychange', keepWhenHidden);
    return () => document.removeEventListener('visibilitychange', keepWhenHidden);
  }, []);

  const handleDelete = async () => {
    setDeleting(true);
    setErrorMessage('');
    try {
      await onDelete(note);
      onClose();
    } catch (error) {
      setErrorMessage(error.message);
      setDeleting(false);
    }
  };

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !deleting && close()}>
      <section className="ios-sheet note-sheet" role="dialog" aria-modal="true" aria-labelledby="note-heading" data-no-swipe>
        <div className="sheet-grabber" />
        <header className="sheet-header">
          <h2 id="note-heading">{isNew ? 'New note' : 'Note'}</h2>
          <button className="sheet-cancel" type="button" disabled={deleting} onClick={close}>Done</button>
        </header>
        <div className="sheet-body">
          <input className="native-input note-title" aria-label="Title" maxLength={TITLE_LIMIT} value={draft.title}
            onChange={change('title')} placeholder="Title (optional)" />
          <textarea className="native-input note-text" aria-label="Note" maxLength={NOTE_LIMIT} value={draft.text}
            onChange={change('text')} placeholder="Write anything…" autoFocus={isNew} />
          {errorMessage && <p className="settings-editor-error" role="alert">{errorMessage}</p>}
          <div className="note-footer">
            <div className="settings-editor-input">
              <span aria-hidden="true">₱</span>
              <input className="native-input" aria-label="Amount (optional)" type="text" inputMode="decimal" value={draft.amount}
                onChange={change('amount')} placeholder="Amount (optional)" />
            </div>
            {!isNew && (
              <ConfirmButton confirmLabel="Tap again" disabled={deleting} onConfirm={handleDelete}>
                {deleting ? 'Deleting…' : 'Delete'}
              </ConfirmButton>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
