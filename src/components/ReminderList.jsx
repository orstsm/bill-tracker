import { useMemo, useState } from 'react';
import { Bell, Check, ChevronRight, StickyNote } from 'lucide-react';
import { formatMoney } from '../lib/money';
import { daysUntil, dueLabel, groupReminders, parseDueOn, REPEATS } from '../lib/reminders';

const shortDate = (date) => date.toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
});

function detailText(reminder) {
  if (reminder.completed_at) return `Done ${shortDate(new Date(reminder.completed_at))}`;
  if (!reminder.due_on) return reminder.notes || `Updated ${shortDate(new Date(reminder.updated_at))}`;
  const repeat = reminder.repeats !== 'none' && REPEATS.find(({ id }) => id === reminder.repeats)?.label;
  return [dueLabel(daysUntil(reminder.due_on)), shortDate(parseDueOn(reminder.due_on)), repeat].filter(Boolean).join(' · ');
}

function ReminderRow({ reminder, due, busy, onToggle, onEdit }) {
  const done = Boolean(reminder.completed_at);
  return (
    <li className={`reminder-row${done ? ' is-done' : ''}`}>
      {reminder.due_on || done ? (
        <button
          className="reminder-check"
          type="button"
          disabled={busy}
          aria-label={`Mark ${reminder.title} ${done ? 'not done' : 'done'}`}
          aria-pressed={done}
          onClick={() => onToggle(reminder)}
        >
          <span><Check aria-hidden="true" /></span>
        </button>
      ) : (
        <span className="reminder-icon"><StickyNote aria-hidden="true" /></span>
      )}
      <button className="reminder-main" type="button" onClick={() => onEdit(reminder)}>
        <span className="reminder-copy">
          <strong>{reminder.title}</strong>
          <span className={due ? 'is-due' : undefined}>{detailText(reminder)}</span>
        </span>
        {reminder.amount !== null && <span className="reminder-amount">{formatMoney(reminder.amount)}</span>}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

export default function ReminderList({ reminders, needsSetup, onComplete, onRestore, onEdit, onAdd }) {
  const groups = useMemo(() => groupReminders(reminders), [reminders]);
  const [busyId, setBusyId] = useState(null);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);

  const toggle = async (reminder) => {
    setBusyId(reminder.id);
    setStatus('');
    setFailed(false);
    try {
      const saved = await (reminder.completed_at ? onRestore : onComplete)(reminder);
      if (!saved.completed_at && !reminder.completed_at) {
        setStatus(`${saved.title}: next on ${shortDate(parseDueOn(saved.due_on))}.`);
      }
    } catch (error) {
      setStatus(error.message);
      setFailed(true);
    } finally {
      setBusyId(null);
    }
  };

  if (needsSetup) {
    return (
      <div className="surface empty-state">
        <Bell size={30} aria-hidden="true" />
        <strong>One step left</strong>
        <span>Run migrate_reminders.sql in Supabase to turn on reminders.</span>
      </div>
    );
  }

  if (!reminders.length) {
    return (
      <div className="surface empty-state">
        <Bell size={30} aria-hidden="true" />
        <strong>Nothing to remember yet</strong>
        <span>Add a tax deadline, a renewal, or a note like your RFID balance.</span>
        <button className="action-button" type="button" onClick={onAdd}>Add reminder</button>
      </div>
    );
  }

  return (
    <div className="content-stack">
      <p className={`reminder-status${failed ? ' is-error' : ''}`} role="status">{status}</p>
      {[
        ['Due now', groups.due],
        ['Coming up', groups.upcoming],
        ['Notes', groups.notes],
        ['Done', groups.done],
      ].map(([heading, items]) => items.length > 0 && (
        <section key={heading}>
          <div className="section-heading"><h2>{heading}</h2></div>
          <ul className="surface reminder-list">
            {items.map((reminder) => (
              <ReminderRow
                key={reminder.id}
                reminder={reminder}
                due={items === groups.due}
                busy={busyId === reminder.id}
                onToggle={toggle}
                onEdit={onEdit}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
