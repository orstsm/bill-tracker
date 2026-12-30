import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { readAllRows } from '../lib/dashboardQueries';
import { nextDueOn } from '../lib/reminders';

export const remindersCacheKey = (userId) => `offline_reminders_${userId}`;

const isMissingTable = (error) => ['PGRST205', '42P01'].includes(error?.code);

function readCache(userId) {
  try {
    return JSON.parse(localStorage.getItem(remindersCacheKey(userId)) || '[]');
  } catch {
    return [];
  }
}

// Reminders load and save on their own, so a problem here never blocks bills.
export default function useReminders(userId) {
  const [reminders, setReminders] = useState(() => readCache(userId));
  const [needsSetup, setNeedsSetup] = useState(false);
  const currentRef = useRef(reminders);
  const savesRef = useRef(0);

  const apply = useCallback((next) => {
    currentRef.current = next;
    setReminders(next);
    try {
      localStorage.setItem(remindersCacheKey(userId), JSON.stringify(next));
    } catch (error) {
      console.warn('Could not cache reminders', error);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const load = async () => {
      if (!navigator.onLine) return;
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
  }, [userId, apply]);

  const save = useCallback(async (reminder) => {
    if (!navigator.onLine) throw new Error('Reconnect to save this reminder.');
    const { data, error } = await supabase.from('reminders')
      .upsert({ ...reminder, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      .select('*')
      .single()
      .abortSignal(AbortSignal.timeout(8000));
    if (error) {
      console.error('Could not save the reminder', error);
      if (isMissingTable(error)) setNeedsSetup(true);
      throw new Error(isMissingTable(error)
        ? 'Reminders need the latest database update.'
        : 'Could not save this reminder. Check your connection and try again.');
    }
    savesRef.current++;
    apply([...currentRef.current.filter(({ id }) => id !== data.id), data]);
    return data;
  }, [userId, apply]);

  const complete = useCallback((reminder) => {
    const nextDate = nextDueOn(reminder);
    return save(nextDate
      ? { ...reminder, due_on: nextDate }
      : { ...reminder, completed_at: new Date().toISOString() });
  }, [save]);

  const restore = useCallback((reminder) => save({ ...reminder, completed_at: null }), [save]);

  const remove = useCallback(async ({ id }) => {
    if (!navigator.onLine) throw new Error('Reconnect to delete this reminder.');
    const { error } = await supabase.from('reminders').delete().eq('id', id).eq('user_id', userId)
      .abortSignal(AbortSignal.timeout(8000));
    if (error) {
      console.error('Could not delete the reminder', error);
      throw new Error('Could not delete this reminder. Check your connection and try again.');
    }
    savesRef.current++;
    apply(currentRef.current.filter((reminder) => reminder.id !== id));
  }, [userId, apply]);

  return { reminders, needsSetup, save, complete, restore, remove };
}
