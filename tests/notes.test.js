import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReminderMessage } from '../src/lib/reminderMessage.js';
import { createNoteQueue, NOTE_LIMIT, searchNotes, splitNote, TITLE_LIMIT, withWaitingNotes } from '../src/lib/notes.js';

const memoryStorage = () => {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
};

test('a note without a title uses its first line', () => {
  assert.deepEqual(splitNote(' RFID ', ' 450 left\n'), { title: 'RFID', notes: '450 left' });
  assert.deepEqual(splitNote('', '\nGroceries\n\nrice\neggs'), { title: 'Groceries', notes: 'rice\neggs' });
  assert.deepEqual(splitNote('', 'one line'), { title: 'one line', notes: '' });
  assert.deepEqual(splitNote(' ', ' \n '), { title: '', notes: '' });

  const long = `${'word 🐶 '.repeat(30)}\nend`;
  const { title, notes } = splitNote('', long);
  assert.ok([...title].length <= TITLE_LIMIT);
  assert.ok(title.endsWith('…'));
  assert.equal(notes, long, 'nothing is lost when the first line is too long for a title');
});

test('notes are found by every word, in the title or the text', () => {
  const notes = [{ title: 'Car RFID', notes: 'Autosweep\nplate 21' }, { title: 'Groceries', notes: 'rice' }];
  assert.deepEqual(searchNotes(notes, 'auto CAR').map(({ title }) => title), ['Car RFID']);
  assert.equal(searchNotes(notes, '  ').length, 2);
  assert.equal(searchNotes(notes, 'car rice').length, 0);
});

test('a note waits on the phone until exactly that version is saved', () => {
  const queue = createNoteQueue('u1', memoryStorage());
  const first = { id: 'a', title: 'First', updated_at: '1' };
  const second = { id: 'a', title: 'Second', updated_at: '2' };
  queue.add(first);
  queue.add(second); // Changed again while the first version was being sent.
  queue.markSaved(first);
  assert.deepEqual(queue.waiting(), [second]);
  queue.add({ id: 'b', title: 'Other', updated_at: '3' });
  queue.markSaved(second);
  assert.deepEqual(queue.waiting().map(({ id }) => id), ['b']);
  queue.remove('b');
  assert.deepEqual(queue.waiting(), []);
});

test('waiting notes replace the saved copy in the list', () => {
  const merged = withWaitingNotes([{ id: 'a', title: 'Old' }, { id: 'b', title: 'B' }], [{ id: 'a', title: 'New' }]);
  assert.deepEqual(merged.map(({ id, title }) => id + title).sort(), ['aNew', 'bB']);
});

test('notes never reach Telegram, and a long text on a reminder stays short there', () => {
  const now = new Date(2026, 11, 29, 9);
  const long = { title: 'Tax', notes: 'x'.repeat(NOTE_LIMIT), amount: null, due_on: '2026-12-29', notify_days_before: 0, completed_at: null };
  assert.equal(buildReminderMessage([{ ...long, due_on: null }], now).message, null);
  assert.ok(buildReminderMessage([long], now).message.length < 400);
});
