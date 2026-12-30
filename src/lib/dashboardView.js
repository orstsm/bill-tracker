import { parseBillingMonth } from './billingMonth.js';
import { BILL_NOTICE_DAYS, billDaysLeft, parseDueDate, SUBSCRIPTION_NOTICE_DAYS, subscriptionDaysLeft } from './dueDates.js';
import { isCreditCardChannel, summarizeMonth, toCentavos } from './money.js';
import { normalizeText, reconcileBillPlaceholders } from './recurringBills.js';
import { getBillingMonth } from './utils.js';
import { isRolloverMarker, openMonths } from './withdrawals.js';

const isUnpaid = (bill) => bill.status !== 'Paid';

function byDueDate(a, b) {
  const first = parseDueDate(a.due_date, a.month);
  const second = parseDueDate(b.due_date, b.month);
  if (!first || !second) return Number(!first) - Number(!second);
  return first - second;
}

function groupByMonth(rows) {
  const months = {};
  for (const row of rows) (months[row.month] ??= []).push(row);
  return months;
}

// Turns saved rows into what the screens show. It has no side effects, so every
// month-end situation can be tested without a browser.
export function buildDashboardView({ bills = [], withdrawals = [], subscriptions = [], recurringBills = [], now = new Date() }) {
  const thisMonth = getBillingMonth(0, now);
  const nextMonth = getBillingMonth(1, now);
  const closedMonths = new Set(withdrawals.filter((entry) => isRolloverMarker(entry)).map((entry) => entry.month));
  const closedEarly = closedMonths.has(thisMonth);
  const appActiveMonth = closedEarly ? nextMonth : thisMonth;
  const earlyRolloverMonth = closedEarly ? thisMonth : null;
  const showsNextMonth = now.getDate() >= 15;

  const visibleBills = reconcileBillPlaceholders(bills, [appActiveMonth, nextMonth]).sort(byDueDate);
  const billsByMonth = groupByMonth(visibleBills);
  const withdrawalsByMonth = groupByMonth(withdrawals.filter((entry) => toCentavos(entry.amount) !== 0));

  const activeStart = parseBillingMonth(appActiveMonth);
  const stillOpen = openMonths(visibleBills, withdrawals, now);
  // An unpaid bill from a past month stays on the list until it is paid. Empty
  // placeholders from months that were never closed are not worth chasing.
  const isEarlier = (bill) => {
    const month = parseBillingMonth(bill.month);
    return month && month < activeStart && (toCentavos(bill.amount) > 0 || stillOpen.includes(bill.month));
  };
  const unpaidBills = visibleBills.filter((bill) => isUnpaid(bill) && (bill.month === appActiveMonth || isEarlier(bill)));
  const earlierMonths = Object.keys(groupByMonth(unpaidBills))
    .filter((month) => month !== appActiveMonth && month !== earlyRolloverMonth)
    .sort((a, b) => parseBillingMonth(a) - parseBillingMonth(b))
    .map((month) => ({ month, bills: billsByMonth[month] }));

  const urgencyMap = {};
  const dueBills = visibleBills.filter((bill) => {
    if (!isUnpaid(bill) || !(unpaidBills.includes(bill) || bill.month === nextMonth)) return false;
    const days = billDaysLeft(bill, now);
    if (days === null || days > BILL_NOTICE_DAYS) return false;
    urgencyMap[bill.id] = days <= 3 ? 'warn3' : 'warn7';
    return true;
  });
  const dueSubscriptions = subscriptions.filter((subscription) => {
    const days = subscription.status === 'Active' ? subscriptionDaysLeft(subscription, now) : null;
    return days !== null && days <= SUBSCRIPTION_NOTICE_DAYS;
  });

  const shownElsewhere = [appActiveMonth, earlyRolloverMonth, showsNextMonth && nextMonth];
  // Bills of a recurring biller would be created again, so only the leftovers of a
  // removed one can be deleted by themselves.
  const recurringNames = new Set(recurringBills.map(({ biller }) => normalizeText(biller)));
  const deletableIds = new Set(visibleBills
    .filter((bill) => isUnpaid(bill) && !closedMonths.has(bill.month) && !recurringNames.has(normalizeText(bill.biller)))
    .map(({ id }) => id));

  const historyMonths = Object.fromEntries(Object.entries(billsByMonth).filter(([month]) => !shownElsewhere.includes(month)));
  const recentWithdrawals = Object.fromEntries(Object.entries(withdrawalsByMonth).map(([month, logs]) => [
    month, { total: summarizeMonth([], logs).totalWithdrawn, logs },
  ]));
  const summaryOf = (month) => summarizeMonth(billsByMonth[month] || [], withdrawalsByMonth[month] || []);
  const unpaidCentavos = unpaidBills.reduce((sum, bill) => sum + (isCreditCardChannel(bill.channel) ? 0 : toCentavos(bill.amount)), 0);

  return {
    appActiveMonth,
    earlyRolloverMonth,
    earlyRolloverBills: billsByMonth[earlyRolloverMonth] || [],
    earlierMonths,
    upcomingMonth: showsNextMonth ? nextMonth : null,
    upcomingBills: appActiveMonth !== nextMonth && showsNextMonth ? billsByMonth[nextMonth] || [] : [],
    currentBills: billsByMonth[appActiveMonth] || [],
    allBills: visibleBills,
    unpaidBills,
    unpaidAmount: unpaidCentavos / 100,
    dueBills,
    dueSubscriptions,
    urgencyMap,
    deletableIds,
    subscriptions,
    historyMonths,
    recentWithdrawals,
    closedMonths,
    summary: summaryOf(appActiveMonth),
    // Savings do not include these months yet, so Available cash has to.
    openMonthOutflows: stillOpen.map((month) => {
      const { billsThisMonth, totalWithdrawn } = summaryOf(month);
      return { month, amount: (toCentavos(billsThisMonth) + toCentavos(totalWithdrawn)) / 100 };
    }),
  };
}
