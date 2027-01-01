const DAY = 24 * 60 * 60 * 1000;

export const REPEATS = [
  { id: 'none', label: 'Never' },
  { id: 'weekly', label: 'Every week', days: 7 },
  { id: 'monthly', label: 'Every month', months: 1 },
  { id: 'quarterly', label: 'Every 3 months', months: 3 },
  { id: 'yearly', label: 'Every year', months: 12 },
];

export const NOTICE_OPTIONS = [
  { days: 0, label: 'On the day' },
  { days: 1, label: '1 day before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
  { days: 14, label: '2 weeks before' },
];

// due_on is a calendar date ('2027-01-15'), so it never shifts with the time zone.
export function parseDueOn(dueOn) {
  const [year, month, day] = String(dueOn ?? '').split('-').map(Number);
  return year && month && day ? new Date(year, month - 1, day) : null;
}

export const shortDate = (date) => date.toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
});

const toDueOn = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-');

export function daysUntil(dueOn, now = new Date()) {
  const due = parseDueOn(dueOn);
  if (!due) return null;
  return Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
}

// The app and the Telegram job share this rule, so they always agree on what is due.
export function isReminderDue(reminder, now = new Date()) {
  if (reminder.completed_at) return false;
  const days = daysUntil(reminder.due_on, now);
  return days !== null && days <= (Number(reminder.notify_days_before) || 0);
}

// The next date in the future, so catching up on a missed reminder takes one tap.
export function nextDueOn({ due_on: dueOn, repeats, anchor_day: anchorDay }, now = new Date()) {
  const repeat = REPEATS.find(({ id }) => id === repeats);
  const start = parseDueOn(dueOn);
  if (!start || !(repeat?.days || repeat?.months)) return null;

  for (let step = 1; ; step++) {
    let next;
    if (repeat.days) {
      next = new Date(start.getFullYear(), start.getMonth(), start.getDate() + step * repeat.days);
    } else {
      const month = start.getMonth() + step * repeat.months;
      const lastDay = new Date(start.getFullYear(), month + 1, 0).getDate();
      next = new Date(start.getFullYear(), month, Math.min(anchorDay || start.getDate(), lastDay));
    }
    const nextDate = toDueOn(next);
    if (daysUntil(nextDate, now) > 0) return nextDate;
  }
}

export function dueLabel(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return '1 day overdue';
  return days < 0 ? `${-days} days overdue` : `In ${days} days`;
}

export function groupReminders(reminders, now = new Date()) {
  const byDate = (a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title);
  const open = reminders.filter((reminder) => !reminder.completed_at);
  const dated = open.filter((reminder) => reminder.due_on).sort(byDate);
  return {
    due: dated.filter((reminder) => isReminderDue(reminder, now)),
    upcoming: dated.filter((reminder) => !isReminderDue(reminder, now)),
    notes: open.filter((reminder) => !reminder.due_on)
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))),
    done: reminders.filter((reminder) => reminder.completed_at)
      .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at))),
  };
}
