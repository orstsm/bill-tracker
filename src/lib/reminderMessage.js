import { toCentavos } from './money.js';
import { daysUntil, isReminderDue, parseDueOn } from './reminders.js';

// Telegram rejects messages over 4,096 characters, so stop well short of it.
const MAX_LENGTH = 3500;
const MAX_NOTE = 200;

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

function dueText(days, dueOn) {
  if (days < 0) return `🚨 <b>OVERDUE by ${-days} day${days === -1 ? '' : 's'}</b>`;
  if (days === 0) return '⏰ <b>TODAY</b>';
  const date = parseDueOn(dueOn).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `In ${days} day${days === 1 ? '' : 's'} (${date})`;
}

function reminderText(reminder, now) {
  const lines = [`• <b>${escapeHtml(reminder.title)}</b>`];
  if (reminder.amount !== null && reminder.amount !== undefined) {
    const pesos = (toCentavos(reminder.amount) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    lines[0] += `: ₱${pesos}`;
  }
  lines.push(`  ↳ ${dueText(daysUntil(reminder.due_on, now), reminder.due_on)}`);
  const note = [...String(reminder.notes ?? '').replace(/\s+/g, ' ').trim()];
  if (note.length) lines.push(`  ↳ <i>${escapeHtml(note.slice(0, MAX_NOTE).join(''))}${note.length > MAX_NOTE ? '…' : ''}</i>`);
  return `${lines.join('\n')}\n\n`;
}

export function buildReminderMessage(reminders, now = new Date()) {
  const due = reminders.filter((reminder) => isReminderDue(reminder, now))
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
  if (!due.length) return { message: null, count: 0 };

  let message = `📝 <b>${due.length} Reminder${due.length === 1 ? '' : 's'}</b>\n\n`;
  let shown = 0;
  for (const reminder of due) {
    const text = reminderText(reminder, now);
    if (message.length + text.length > MAX_LENGTH) break;
    message += text;
    shown++;
  }
  if (shown < due.length) message += `…and ${due.length - shown} more in the app.\n\n`;
  return { message: `${message}<i>Mark these done in the Bill Tracker app.</i>`, count: due.length };
}
