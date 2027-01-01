import { useDeferredValue, useMemo, useState } from 'react';
import { StickyNote } from 'lucide-react';
import { formatMoney } from '../lib/money';
import { searchNotes } from '../lib/notes';
import { shortDate } from '../lib/reminders';

const SEARCH_FROM = 6; // A shorter list is quicker to read than to search.
const PREVIEW_LENGTH = 160;

function NoteRow({ note, waiting, onEdit }) {
  return (
    <li>
      <button className="note-row" type="button" onClick={() => onEdit(note)}>
        <span className="note-row-title">
          <strong>{note.title}</strong>
          {note.amount !== null && <span className="reminder-amount">{formatMoney(note.amount)}</span>}
        </span>
        {note.notes && <span className="note-preview">{note.notes.slice(0, PREVIEW_LENGTH)}</span>}
        <small>{waiting ? 'On this phone only, not synced yet' : shortDate(new Date(note.updated_at))}</small>
      </button>
    </li>
  );
}

export default function NoteList({ notes, waitingIds, tooLong, needsSetup, onEdit, onAdd }) {
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query);
  const found = useMemo(() => searchNotes(notes, search), [notes, search]);

  if (!notes.length) {
    return (
      <div className="surface empty-state">
        <StickyNote size={30} aria-hidden="true" />
        <strong>No notes yet</strong>
        <span>Write down anything: a list, an account number, or your RFID balance.</span>
        <button className="action-button" type="button" onClick={onAdd}>Write a note</button>
      </div>
    );
  }

  return (
    <div className="content-stack">
      {(tooLong || needsSetup) && (
        <p className="reminder-status is-error" role="status">
          {needsSetup ? 'Notes' : 'Notes over 500 characters'} stay on this phone only until you run migrate_reminders.sql in Supabase.
        </p>
      )}
      {(notes.length >= SEARCH_FROM || query) && (
        <input className="native-input note-search" type="search" aria-label="Search notes" value={query}
          onChange={(event) => setQuery(event.target.value)} placeholder="Search notes" />
      )}
      {found.length > 0 ? (
        <ul className="surface note-list">
          {found.map((note) => <NoteRow key={note.id} note={note} waiting={waitingIds.has(note.id)} onEdit={onEdit} />)}
        </ul>
      ) : (
        <p className="reminder-status" role="status">No note contains “{search.trim()}”.</p>
      )}
    </div>
  );
}
