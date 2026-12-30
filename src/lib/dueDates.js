import { parseBillingMonth } from './billingMonth.js';

const DAY = 24 * 60 * 60 * 1000;

// The app and the Telegram alert share these, so they always agree on what is due.
export const BILL_NOTICE_DAYS = 7;
export const SUBSCRIPTION_NOTICE_DAYS = 5;

// Reads "15th", "12 - Current", "1/15", "2027-01-15" and "End of month".
function parseDueDay(text) {
  const slashed = /\b(\d{1,2})\/(\d{1,2})\b/.exec(text);
  if (slashed) {
    const [first, second] = slashed.slice(1).map(Number);
    return first > 12 ? first : second;
  }
  const day = /\b\d{4}-\d{1,2}-(\d{1,2})\b/.exec(text)?.[1] ?? /\d+/.exec(text)?.[0];
  if (day) return Number(day);
  return /\b(end|last|eom)\b/.test(text) ? 31 : 0;
}

function monthStart(label) {
  const month = parseBillingMonth(label) || new Date(label);
  return Number.isNaN(month.getTime()) ? new Date() : month;
}

// Returns null when a bill has no date to go by. Days past the end of a short
// month fall on its last day.
export function parseDueDate(dueDate, billingMonth) {
  const text = String(dueDate ?? '').toLowerCase();
  const day = text.includes('any') ? 0 : parseDueDay(text);
  if (!day) return null;

  const start = monthStart(billingMonth);
  const month = start.getMonth() + (/next|following/.test(text) ? 1 : 0);
  const lastDay = new Date(start.getFullYear(), month + 1, 0).getDate();
  return new Date(start.getFullYear(), month, Math.min(day, lastDay));
}

export function calendarDaysUntil(date, now = new Date()) {
  const midnight = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((midnight(date) - midnight(now)) / DAY);
}

export function billDaysLeft(bill, now = new Date()) {
  const date = parseDueDate(bill.due_date, bill.month);
  return date && calendarDaysUntil(date, now);
}

export function subscriptionDaysLeft(subscription, now = new Date()) {
  const date = new Date(subscription.renewal_date ?? NaN);
  return Number.isNaN(date.getTime()) ? null : calendarDaysUntil(date, now);
}
