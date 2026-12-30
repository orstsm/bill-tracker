export const DEFAULT_WEEKLY_BUDGET = 5000;

const displayPesos = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
});

const decimalPesos = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function toCentavos(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  const centavos = Number(decimalPesos.format(number).replace('.', ''));
  return Number.isSafeInteger(centavos) ? centavos || 0 : 0;
}

export function formatMoney(value) {
  return displayPesos.format(toCentavos(value) / 100);
}

export function moneyDraft(value) {
  const centavos = toCentavos(value);
  return centavos % 100 === 0 ? String(centavos / 100) : (centavos / 100).toFixed(2);
}

export function parseMoneyInput(value, { allowNegative = false } = {}) {
  const text = value.trim().replace(/^(-?)₱\s*/, '$1');
  if (!/^-?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const amount = Number(text.replaceAll(',', ''));
  if (!Number.isSafeInteger(Math.round(amount * 100)) || (!allowNegative && amount < 0)) return null;
  return toCentavos(amount) / 100;
}

export function resolveWeeklyBudget(databaseValue, localValue) {
  for (const value of [databaseValue, localValue]) {
    if (value == null || String(value).trim() === '') continue;
    const amount = parseMoneyInput(String(value));
    if (amount !== null) return amount;
    // Older database rows can contain more than two fractional digits.
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0 && Number.isSafeInteger(Math.round(number * 100))) {
      return toCentavos(number) / 100;
    }
  }
  return DEFAULT_WEEKLY_BUDGET;
}

// "CC", "BPI CC" and "BPICC" are credit cards; "Savings Account" is not.
// close_billing_month applies the same rule in SQL. Change both together.
export function isCreditCardChannel(channel) {
  return /CC(?![A-Z])/.test((channel || '').toUpperCase());
}

// "BPI Credit Card" is saved as "BPI CC", the spelling the rule above knows.
export function normalizeChannel(channel) {
  return channel.trim().replace(/credit\s*card/gi, 'CC');
}

// The total under a month's bills. Credit card bills are left out, as they are
// in summarizeMonth, because they are not paid from cash.
export function billTotals(bills) {
  let total = 0;
  let count = 0;
  let missingCount = 0;

  for (const bill of bills) {
    if (isCreditCardChannel(bill.channel)) continue;
    const amount = toCentavos(bill.amount);
    total += amount;
    count++;
    if (amount === 0 && bill.status !== 'Paid') missingCount++;
  }
  return { total: total / 100, count, missingCount, creditCardCount: bills.length - count };
}

export function summarizeMonth(bills, withdrawals) {
  let billCentavos = 0;
  let paidCentavos = 0;
  let withdrawalCentavos = 0;
  let countPaid = 0;

  for (const bill of bills) {
    const paid = bill.status === 'Paid';
    if (paid) countPaid++;
    if (isCreditCardChannel(bill.channel)) continue;
    const amount = toCentavos(bill.amount);
    billCentavos += amount;
    if (paid) paidCentavos += amount;
  }
  for (const withdrawal of withdrawals) withdrawalCentavos += toCentavos(withdrawal.amount);

  return {
    billsThisMonth: billCentavos / 100,
    paidThisMonth: paidCentavos / 100,
    totalWithdrawn: withdrawalCentavos / 100,
    countPaid,
    countTotal: bills.length,
  };
}

// earlierOutflows: finished months that are not closed yet, so savings do not
// include them.
export function cashPosition(settings, summary, earlierOutflows = []) {
  const outflows = toCentavos(summary.billsThisMonth) + toCentavos(summary.totalWithdrawn);
  const earlier = earlierOutflows.reduce((sum, { amount }) => sum + toCentavos(amount), 0);
  return {
    totalOutflows: outflows / 100,
    netPosition: (toCentavos(settings.income) + toCentavos(settings.savings) - outflows - earlier) / 100,
    remainingThisMonth: (toCentavos(summary.billsThisMonth) - toCentavos(summary.paidThisMonth)) / 100,
  };
}
