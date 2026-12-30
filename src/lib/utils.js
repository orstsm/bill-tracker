import { DEFAULT_WEEKLY_BUDGET, toCentavos } from './money.js';
import { parseBillingMonth } from './billingMonth.js';

export function getBillingMonth(offset = 0, date = new Date()) {
  const month = new Date(date.getFullYear(), date.getMonth() + offset, 1);
  return month.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export function getCurrentMonthStr() {
  return getBillingMonth();
}

export function getNextMonthStr() {
  return getBillingMonth(1);
}

export function sortMonthsDescending(monthsArray) {
  const monthOrder = { 'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5, 'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11 };
  return monthsArray.sort((a, b) => {
    let [mA, yA] = a.split(' ');
    let [mB, yB] = b.split(' ');
    yA = parseInt(yA) || new Date().getFullYear();
    yB = parseInt(yB) || new Date().getFullYear();
    
    if (yA !== yB) return yB - yA;
    return monthOrder[mB] - monthOrder[mA];
  });
}

// Logic: due dates like "12 - Current", "5 - Next"
export function parseDueDateLogic(str, billMonthStr) {
  if (!str || String(str).toLowerCase().includes("any")) return null;
  
  let match = String(str).match(/\d+/);
  if (!match) return null;
  
  let day = parseInt(match[0]);
  
  const baseDate = parseBillingMonth(billMonthStr) || new Date();
  
  let month = baseDate.getMonth();
  let year = baseDate.getFullYear();

  const lowerStr = String(str).toLowerCase();
  if (lowerStr.includes("next") || lowerStr.includes("following")) {
    month++;
    if (month > 11) { month = 0; year++; }
  }

  const maxDaysInMonth = new Date(year, month + 1, 0).getDate();
  if (day > maxDaysInMonth) day = maxDaysInMonth;

  return new Date(year, month, day);
}

export function withTimeout(promise, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
    promise
      .then(value => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(err => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function getRemainingMondays(billingMonth, now = new Date()) {
  let current = new Date(now);
  current.setHours(0, 0, 0, 0);
  if (billingMonth && billingMonth !== getBillingMonth(0, now)) {
    const start = parseBillingMonth(billingMonth);
    if (!start || start < current) return 0;
    current = start;
  }
  const endOfMonth = new Date(current.getFullYear(), current.getMonth() + 1, 0);

  let count = 0;
  while (current <= endOfMonth) {
    if (current.getDay() === 1) {
      count++;
    }
    current.setDate(current.getDate() + 1);
  }

  return count;
}

export function calculateProjectedCash(netPosition, remainingMondays, weeklyBudget = DEFAULT_WEEKLY_BUDGET) {
  const available = toCentavos(netPosition);
  const mondays = Math.max(0, Number(remainingMondays) || 0);
  const budget = Math.max(0, toCentavos(weeklyBudget));
  return (available - (mondays * budget)) / 100;
}
