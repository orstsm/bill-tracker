import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { readAllRows } from '../lib/dashboardQueries';
import { createNoteQueue, withWaitingNotes } from '../lib/notes';
import { nextDueOn } from '../lib/reminders';

export const remindersCacheKey = (userId) => `offline_reminders_${userId}`;

const isMissingTable = (error) => ['PGRST205', '42P01'].includes(error?.code);
const isTooLong = (error) => error?.code === '23514';

function readCache(userId) {
  try {
    return JSON.parse(localStorage.getItem(remindersCacheKey(userId)) || '[]');
  } catch {
    return [];
  }
}

// Reminders and notes share one table: a note is a row without a date. They load
// and save on their own, so a problem here never blocks bills.
export default function useReminders(userId) {
  const noteQueue = useMemo(() => createNoteQueue(userId), [userId]);
  const [saved, setSaved] = useState(() => readCache(userId));
  const [waiting, setWaiting] = useState(noteQueue.waiting);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [notesTooLong, setNotesTooLong] = useState(false);
  const savedRef = useRef(saved);
  const savesRef = useRef(0);
  const sendingRef = useRef(null);
  const reminders = useMemo(() => withWaitingNotes(saved, waiting), [saved, waiting]);
  const waitingIds = useMemo(() => new Set(waiting.map(({ id }) => id)), [waiting]);

  const apply = useCallback((next) => {
    savedRef.current = next;
    setSaved(next);
    try {
      localStorage.setItem(remindersCacheKey(userId), JSON.stringify(next));
    } catch (error) {
      console.warn('Could not cache reminders', error);
    }
  }, [userId]);

  const write = useCallback(async (reminder) => {
    const { data, error } = await supabase.from('reminders')
      .upsert({ ...reminder, user_id: userId }, { onConflict: 'id' })
      .select('*')
      .single()
      .abortSignal(AbortSignal.timeout(8000));
    if (error) {
      if (isMissingTable(error)) setNeedsSetup(true);
      throw error;
    }
    savesRef.current++;
    apply([...savedRef.current.filter(({ id }) => id !== data.id), data]);
    return data;
  }, [userId, apply]);

  // Sends the waiting notes one by one. Whatever fails stays for the next try.
  const sendNotes = useCallback(() => {
    sendingRef.current ??= (async () => {
      const tried = new Set();
      const nextNote = () => noteQueue.waiting().find(({ id, updated_at }) => !tried.has(id + updated_at));
      let tooLong = false;
      for (let note = nextNote(); note; note = nextNote()) {
        if (!navigator.onLine) return;
        tried.add(note.id + note.updated_at);
        try {
          await write(note);
          noteQueue.markSaved(note);
          setWaiting(noteQueue.waiting());
        } catch (error) {
          console.warn('A note is still waiting to sync', error);
          if (!isTooLong(error)) return;
          tooLong = true;
        }
      }
      setNotesTooLong(tooLong);
    })().finally(() => { sendingRef.current = null; });
    return sendingRef.current;
  }, [noteQueue, write]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const load = async () => {
      if (!navigator.onLine) return;
      await sendNotes();
      const saves = savesRef.current;
      try {
        const rows = await readAllRows(
          () => supabase.from('reminders').select('*').eq('user_id', userId).order('id'),
          AbortSignal.timeout(8000),
        );
        // Skip a response that started before a newer save on this device.
        if (!active || saves !== savesRef.current) return;
        apply(rows);
        setNeedsSetup(false);
      } catch (error) {
        if (active && isMissingTable(error)) setNeedsSetup(true);
        else console.warn('Could not refresh reminders; showing the saved copy', error);
      }
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('online', load);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.removeEventListener('online', load);
    };
  }, [userId, apply, sendNotes]);

  const save = useCallback(async (reminder) => {
    if (!navigator.onLine) throw new Error('Reconnect to save this reminder.');
    try {
      return await write({ ...reminder, updated_at: new Date().toISOString() });
    } catch (error) {
      console.error('Could not save the reminder', error);
      throw new Error(isMissingTable(error)
        ? 'Reminders need the latest database update.'
        : 'Could not save this reminder. Check your connection and try again.');
    }
  }, [write]);

  const saveNote = useCallback((note) => {
    try {
      noteQueue.add({ ...note, updated_at: new Date().toISOString() });
    } catch {
      throw new Error('This phone has no space left for the note.');
    }
    setWaiting(noteQueue.waiting());
    sendNotes();
  }, [noteQueue, sendNotes]);

  const complete = useCallback((reminder) => {
    const nextDate = nextDueOn(reminder);
    return save(nextDate
      ? { ...reminder, due_on: nextDate }
      : { ...reminder, completed_at: new Date().toISOString() });
  }, [save]);

  const restore = useCallback((reminder) => save({ ...reminder, completed_at: null }), [save]);

  const remove = useCallback(async ({ id }) => {
    await sendingRef.current; // Otherwise a note still on its way would come back.
    if (savedRef.current.some((reminder) => reminder.id === id)) {
      if (!navigator.onLine) throw new Error('Reconnect to delete this.');
      const { error } = await supabase.from('reminders').delete().eq('id', id).eq('user_id', userId)
        .abortSignal(AbortSignal.timeout(8000));
      if (error) {
        console.error('Could not delete the reminder', error);
        throw new Error('Could not delete this. Check your connection and try again.');
      }
      savesRef.current++;
      apply(savedRef.current.filter((reminder) => reminder.id !== id));
    }
    noteQueue.remove(id);
    setWaiting(noteQueue.waiting());
  }, [userId, apply, noteQueue]);

  return { reminders, needsSetup, waitingIds, notesTooLong, save, saveNote, complete, restore, remove };
}
