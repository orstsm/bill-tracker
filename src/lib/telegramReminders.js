import { BILL_NOTICE_DAYS, parseDueDate, SUBSCRIPTION_NOTICE_DAYS } from './dueDates.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renewalText(days) {
  if (days < 0) return `Renewal date passed ${-days} day${days === -1 ? '' : 's'} ago`;
  if (days === 0) return 'Renews today';
  return `Renews in ${days} day${days === 1 ? '' : 's'}`;
}

// Pure formatting/eligibility step; callers must supply freshly saved records.
export function buildTelegramReminder({ bills = [], subscriptions = [], now = new Date() }) {
    const currentMonth = now.toLocaleString('default', { month: 'long', year: 'numeric' });
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);

    // 5. Filter for bills due within 7 days
    const dueBills = [];
    const seenBills = new Set();
    for (const b of (bills || [])) {
      // amount is the only saved bill balance in the current schema. Paid
      // bills retain their original amount, so status must also be checked.
      const amount = Number(b.amount);
      const status = String(b.status ?? '').trim().toLowerCase();
      if (!b.id || !['unpaid', 'partially paid', 'partial'].includes(status)
        || !Number.isFinite(amount) || Math.round(amount * 100) <= 0) continue;
      const key = JSON.stringify([b.user_id, b.id]);
      if (seenBills.has(key)) continue;
      seenBills.add(key);
      const dueDate = parseDueDate(b.due_date, b.month || currentMonth);
      if (dueDate) {
        dueDate.setHours(0, 0, 0, 0);

        const diffMs = dueDate.getTime() - today.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays <= BILL_NOTICE_DAYS) {
          dueBills.push({ ...b, diffDays });
        }
      }
    }

    // 6. Filter for subscriptions renewing within 5 days
    const dueSubs = [];
    const seenSubscriptions = new Set();
    for (const sub of (subscriptions || [])) {
      if (!sub.id || String(sub.status ?? '').trim().toLowerCase() !== 'active'
        || !sub.renewal_date) continue;
      const key = JSON.stringify([sub.user_id, sub.id]);
      if (seenSubscriptions.has(key)) continue;
      seenSubscriptions.add(key);
      const renewalDate = new Date(sub.renewal_date);
      renewalDate.setHours(0, 0, 0, 0);

      const diffMs = renewalDate.getTime() - today.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays <= SUBSCRIPTION_NOTICE_DAYS) {
        dueSubs.push({ ...sub, diffDays });
      }
    }

    if (dueBills.length === 0 && dueSubs.length === 0) {
      return { message: null, dueBills, dueSubs };
    }

    dueBills.sort((a, b) => a.diffDays - b.diffDays);
    dueSubs.sort((a, b) => a.diffDays - b.diffDays);

    // 7. Format Telegram message with HTML escaping to prevent parse errors
    let message = '';

    if (dueBills.length > 0) {
      message += `⚠️ <b>Action Required: ${dueBills.length} Bill${dueBills.length > 1 ? 's' : ''} Due Soon!</b>\n\n`;
      dueBills.forEach((b) => {
        const amt = Number(b.amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        let status = '';
        if (b.diffDays < 0) {
          status = `🚨 <b>OVERDUE by ${Math.abs(b.diffDays)} day${b.diffDays === -1 ? '' : 's'}</b>`;
        } else if (b.diffDays === 0) {
          status = `⏰ <b>DUE TODAY</b>`;
        } else {
          status = `Due in ${b.diffDays} day${b.diffDays === 1 ? '' : 's'}`;
        }
        message += `• <b>${escapeHtml(b.biller)}</b>: ₱${amt}\n  ↳ ${status}\n\n`;
      });
    }

    if (dueSubs.length > 0) {
      if (message !== '') message += `---\n\n`;
      message += `🔄 <b>Heads up: ${dueSubs.length} Subscription${dueSubs.length > 1 ? 's' : ''} Renewing Soon!</b>\n\n`;
      dueSubs.forEach((sub) => {
        const amt = Number(sub.amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        message += `• <b>${escapeHtml(sub.name)}</b>: ₱${amt}\n  ↳ ${renewalText(sub.diffDays)} (${escapeHtml(sub.cycle)})\n  ↳ <i>Ignore this if keeping it, or cancel now to avoid charges.</i>\n\n`;
      });
    }

    message += `<i>Please manage these inside the Bill Tracker app.</i>`;


    return { message, dueBills, dueSubs };
}
