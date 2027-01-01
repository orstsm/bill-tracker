export const NOTE_LIMIT = 10000; // Same as in migrate_reminders.sql.
export const TITLE_LIMIT = 80;

// The database needs a title. Without one, the first line of the note is used.
export function splitNote(title, text) {
  const body = text.trim();
  if (title.trim()) return { title: title.trim(), notes: body };
  const [firstLine] = body.split('\n', 1);
  const letters = [...firstLine.trim()];
  if (letters.length <= TITLE_LIMIT) return { title: letters.join(''), notes: body.slice(firstLine.length).trim() };
  return { title: `${letters.slice(0, TITLE_LIMIT - 1).join('').trim()}…`, notes: body };
}

export function searchNotes(notes, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return notes.filter((note) => {
    const text = `${note.title}\n${note.notes}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function withWaitingNotes(saved, waiting) {
  const ids = new Set(waiting.map(({ id }) => id));
  return [...saved.filter(({ id }) => !ids.has(id)), ...waiting];
}

// Notes are kept on the phone first and leave this list once the database has them.
export function createNoteQueue(userId, storage = localStorage) {
  const key = `offline_notes_${userId}`;
  const read = () => JSON.parse(storage.getItem(key) || '[]');
  const write = (notes) => storage.setItem(key, JSON.stringify(notes));

  return {
    waiting: read,
    add: (note) => write([...read().filter(({ id }) => id !== note.id), note]),
    remove: (id) => write(read().filter((note) => note.id !== id)),
    // A note changed again while it was being sent has to be sent again.
    markSaved: (sent) => write(read().filter((note) => note.id !== sent.id || note.updated_at !== sent.updated_at)),
  };
}
