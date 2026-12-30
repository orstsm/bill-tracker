import { memo, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import ConfirmButton from './ConfirmButton';
import { formatMoney } from '../lib/money';
import { sortMonthsDescending } from '../lib/utils';

const shortAmount = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = (date) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function CashTrend({ months, withdrawals }) {
  const highest = Math.max(...months.map((month) => withdrawals[month].total));
  return (
    <div className="surface cash-trend" role="img" aria-label={months.map((month) => `${month}: ${formatMoney(withdrawals[month].total)}`).join(', ')}>
      {months.map((month) => {
        const { total } = withdrawals[month];
        return (
          <div className="cash-trend-month" key={month}>
            <span className="cash-trend-value">₱{shortAmount.format(total)}</span>
            <span className="cash-trend-track">
              <span className="cash-trend-bar" style={{ height: `${Math.max(2, (total / highest) * 100)}%` }} />
            </span>
            <span className="cash-trend-label">{month.slice(0, 3)}</span>
          </div>
        );
      })}
    </div>
  );
}

function CashLog({ withdrawals, closedMonths, onDelete }) {
  const sortedMonths = useMemo(() => sortMonthsDescending(Object.keys(withdrawals || {})), [withdrawals]);
  const [chosenMonth, setChosenMonth] = useState(undefined); // undefined: the newest one
  const [deletingId, setDeletingId] = useState(null);
  const expandedMonth = chosenMonth === undefined ? sortedMonths[0] : chosenMonth;

  if (!sortedMonths.length) {
    return (
      <div className="surface empty-state">
        <strong>No withdrawals yet</strong>
        <span>Cash withdrawals you log will appear here.</span>
      </div>
    );
  }

  const remove = async (entry) => {
    setDeletingId(entry.id);
    await onDelete(entry);
    setDeletingId(null);
  };

  return (
    <div className="content-stack">
      <section>
        <div className="section-heading"><h2>6-month cash trend</h2></div>
        <CashTrend months={sortedMonths.slice(0, 6).reverse()} withdrawals={withdrawals} />
      </section>

      <section className="section-gap">
        <div className="section-heading"><h2>Withdrawals</h2></div>
        <div className="content-stack">
          {sortedMonths.map((month) => {
            const expanded = expandedMonth === month;
            const isClosed = closedMonths.has(month);
            return (
              <div className="surface" key={month}>
                <button className="accordion-header" type="button" onClick={() => setChosenMonth(expanded ? null : month)} aria-expanded={expanded} data-no-swipe>
                  <span className="accordion-title">{month}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="accordion-meta">{formatMoney(withdrawals[month].total)}</span>
                    {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </span>
                </button>
                {expanded && (
                  <div className="accordion-content">
                    {withdrawals[month].logs.map((log) => (
                      <div className="settings-row" key={log.id}>
                        <span>
                          <strong style={{ fontSize: 15 }}>{log.reason}</strong><br />
                          <span className="accordion-meta">{log.date ? shortDate(log.date) : 'No date'}</span>
                        </span>
                        <span className="withdrawal-side">
                          <strong style={{ color: 'var(--danger)', fontVariantNumeric: 'tabular-nums' }}>−{formatMoney(log.amount)}</strong>
                          {!isClosed && (
                            <ConfirmButton
                              className="withdrawal-delete"
                              disabled={deletingId === log.id}
                              confirmLabel="Tap again to delete"
                              onConfirm={() => remove(log)}
                              aria-label={`Delete ${log.reason} withdrawal`}
                            >
                              Delete
                            </ConfirmButton>
                          )}
                        </span>
                      </div>
                    ))}
                    {isClosed && <p className="withdrawal-note">This month is closed and already in your savings, so its withdrawals can’t change.</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default memo(CashLog);
