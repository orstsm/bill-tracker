import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  History,
  Home,
  LogOut,
  MinusCircle,
  Plus,
  Settings,
  StickyNote,
  Wallet,
} from 'lucide-react';
import BillList from './BillList';
import SubscriptionList from './SubscriptionList';
import AddBillerModal from './AddBillerModal';
import RemoveBillerModal from './RemoveBillerModal';
import WithdrawModal from './WithdrawModal';
import AddSubModal from './AddSubModal';
import BillyGreeting from './BillyGreeting';
import CashLog from './CashLog';
import HeaderMascot from './HeaderMascot';
import useBillyMotion from '../hooks/useBillyMotion';
import NoteList from './NoteList';
import NoteSheet from './NoteSheet';
import ReminderList from './ReminderList';
import ReminderSheet from './ReminderSheet';
import SettingsMoneyEditor from './SettingsMoneyEditor';
import { SETTINGS_FIELDS } from '../data/settingsFields';
import { parseDueDate } from '../lib/dueDates';
import { billTotals, formatMoney as money, toCentavos } from '../lib/money';
import { groupReminders } from '../lib/reminders';
import { billyStatus } from '../lib/speech';
import { calculateProjectedCash, getCurrentMonthStr, sortMonthsDescending } from '../lib/utils';

const NAV_ITEMS = [
  { id: 'active', label: 'Home', icon: Home },
  { id: 'due', label: 'Bills', icon: AlertCircle },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'cashLog', label: 'Activity', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function SettingsMoneyRow({ field, icon: Icon, amount, onEdit, disabled }) {
  const { label } = SETTINGS_FIELDS[field];
  return (
    <button className="settings-row settings-money-row" type="button" disabled={disabled} onClick={() => onEdit(field)}>
      <span className="settings-label"><Icon size={19} aria-hidden="true" /> {label}</span>
      <span className="settings-value">
        {money(amount)}
        <ChevronDown size={15} aria-hidden="true" />
      </span>
    </button>
  );
}

const getAttentionMessage = (bills, subscriptions, reminders) => {
  const names = [...new Set([
    ...bills.map((bill) => bill.biller),
    ...subscriptions.map((subscription) => subscription.name),
    ...reminders.map((reminder) => reminder.title),
  ].filter(Boolean))];

  if (names.length === 0) return '';
  const list = names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${list} ${names.length === 1 ? 'needs' : 'need'} attention!`;
};

function PageHeader({ title, eyebrow, action, actionLabel = 'Add', mascot, mascotActive = false }) {
  return (
    <header className={`page-header${mascot ? ' page-header-with-mascot' : ''}`}>
      <div className="page-header-copy">
        {eyebrow && <p className="page-eyebrow">{eyebrow}</p>}
        <div className="page-header-title-row">
          <h1 className="page-title">{title}</h1>
          {mascot && <HeaderMascot scene={mascot} active={mascotActive} />}
        </div>
      </div>
      {action && (
        <button className="icon-button" type="button" onClick={action} aria-label={actionLabel} data-no-swipe>
          <Plus aria-hidden="true" />
        </button>
      )}
    </header>
  );
}

function MetricCard({ label, value, tone, foot, progress, onClick }) {
  return (
    <button className="metric-card" type="button" onClick={onClick} data-no-swipe>
      <span className="metric-label">{label}</span>
      <span className={`metric-value ${tone || ''}`}>{value}</span>
      {typeof progress === 'number' && (
        <span className="progress-line" aria-label={`${Math.round(progress)}% paid`}>
          <span style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </span>
      )}
      <span className="metric-foot">{foot} ›</span>
    </button>
  );
}

const HOME_SEGMENTS = [
  { id: 'current', label: 'This Month' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'subscriptions', label: 'Subscriptions', compactLabel: 'Subs' },
];

function SegmentedControl({ items, label, value, onChange }) {
  return (
    <div className="segmented-control" role="tablist" aria-label={label} data-no-swipe>
      {items.map((item) => (
        <button
          className="segment-button"
          type="button"
          role="tab"
          key={item.id}
          aria-selected={value === item.id}
          onClick={() => onChange(item.id)}
        >
          <span className="full-segment-label">{item.label}</span>
          <span className="compact-segment-label">{item.compactLabel || item.label}</span>
        </button>
      ))}
    </div>
  );
}

function MonthSection({ title, meta, expanded, onToggle, children }) {
  return (
    <section className="surface">
      <button className="accordion-header" type="button" onClick={onToggle} aria-expanded={expanded} data-no-swipe>
        <span className="accordion-title">{title}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {meta && <span className="accordion-meta">{meta}</span>}
          {expanded ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </span>
      </button>
      {expanded && <div className="accordion-content">{children}</div>}
    </section>
  );
}

function EmptyState({ title, detail }) {
  return (
    <div className="surface empty-state">
      <CheckCircle2 size={30} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function DetailSheet({ type, onClose, data, onViewBills, onEditBudget }) {
  if (!type) return null;
  const projected = calculateProjectedCash(data.netPosition, data.remainingMondays, data.settings.weeklyBudget);
  const content = {
    available: {
      title: 'Available Cash',
      rows: [
        ['Savings balance', money(data.settings.savings)],
        ['Monthly income', money(data.settings.income)],
        ['Bills this month', `−${money(data.summary.billsThisMonth)}`],
        ['Cash withdrawn', `−${money(data.summary.totalWithdrawn)}`],
        ...data.openMonthOutflows.map(({ month, amount }) => [`${month}, not closed yet`, `−${money(amount)}`]),
        ['Available now', money(data.netPosition)],
      ],
    },
    outflows: {
      title: 'Month Outflows',
      rows: [
        ['Bills this month', money(data.summary.billsThisMonth)],
        ['Cash withdrawals', money(data.summary.totalWithdrawn)],
        ['Total outflows', money(data.totalOutflows)],
      ],
    },
    projected: {
      title: 'Projected Cash',
      rows: [
        ['Available now', money(data.netPosition)],
        ['Mondays remaining', String(data.remainingMondays)],
        ['Planned per Monday', money(data.settings.weeklyBudget)],
        ['Projected month-end', money(projected)],
      ],
    },
    unpaid: {
      title: 'Unpaid Bills',
      rows: [
        ['Bills remaining', String(data.unpaidCount)],
        ['Amount remaining', money(data.unpaidAmount)],
        ['Bills requiring attention', String(data.actionItemsDue)],
      ],
    },
  }[type];

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="detail-sheet-title" data-no-swipe>
        <div className="sheet-grabber" />
        <header className="sheet-header">
          <h2 id="detail-sheet-title">{content.title}</h2>
          <button className="sheet-cancel" type="button" onClick={onClose}>Done</button>
        </header>
        <div className="detail-list">
          {content.rows.map(([label, value], index) => (
            <div className="detail-row" key={label}>
              <span>{label}</span>
              <strong className={index === content.rows.length - 1 ? 'positive' : ''}>{value}</strong>
            </div>
          ))}
        </div>
        {type === 'unpaid' && (
          <button className="primary-button" type="button" style={{ marginTop: 16 }} onClick={onViewBills}>View Bills</button>
        )}
        {type === 'projected' && (
          <button className="primary-button" type="button" style={{ marginTop: 16 }} onClick={onEditBudget}>Edit weekly budget</button>
        )}
      </section>
    </div>
  );
}

function HistorySections({ historyMonths, expandedMonth, setExpandedMonth, billActions }) {
  const months = sortMonthsDescending(Object.keys(historyMonths || {}));
  if (!months.length) return <EmptyState title="No previous bills" detail="Closed months will appear here." />;
  return (
    <div className="content-stack">
      {months.map((month) => {
        const expanded = expandedMonth === month;
        const { total } = billTotals(historyMonths[month]);
        const unpaid = historyMonths[month].filter((bill) => bill.status !== 'Paid').length;
        return (
          <MonthSection
            key={month}
            title={month}
            meta={unpaid ? `${unpaid} unpaid · ${money(total)}` : `Paid ${money(total)}`}
            expanded={expanded}
            onToggle={() => setExpandedMonth(expanded ? null : month)}
          >
            <BillList bills={historyMonths[month]} {...billActions} isHistory showTotal />
          </MonthSection>
        );
      })}
    </div>
  );
}

// Closing cannot be undone, so say exactly which bills it will change.
function UnpaidBeforeClosing({ month, bills }) {
  const unpaid = bills.filter((bill) => bill.status !== 'Paid');
  if (!unpaid.length) return null;
  const missing = unpaid.some((bill) => toCentavos(bill.amount) === 0);
  return (
    <section className="closing-check" aria-label="Bills not paid yet">
      <strong>{unpaid.length === 1 ? '1 bill is' : `${unpaid.length} bills are`} not marked paid</strong>
      <ul>
        {unpaid.map((bill) => {
          const date = parseDueDate(bill.due_date, bill.month);
          return (
            <li key={bill.id}>
              <span>{bill.biller}{date && <small>Due {date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small>}</span>
              <strong className={toCentavos(bill.amount) === 0 ? 'danger' : undefined}>{toCentavos(bill.amount) === 0 ? 'No amount' : money(bill.amount)}</strong>
            </li>
          );
        })}
      </ul>
      <p>
        Closing {month} marks {unpaid.length === 1 ? 'it' : 'them'} paid and stops the Telegram alerts.
        {missing && ' Bills with no amount are saved as ₱0.00, and amounts can’t change after closing.'}
      </p>
    </section>
  );
}

export default function IosDashboard(props) {
  const [billsOverviewExpanded, setBillsOverviewExpanded] = useState(false);
  const billsOverviewRef = useRef(null);
  const pendingBillFocusRef = useRef(null);
  const pendingSettingsEditRef = useRef(null);
  const [billyMoves, toggleBillyMoves] = useBillyMotion();
  const [notesView, setNotesView] = useState('notes');

  const {
    activeTab,
    navigateToTab,
    homeTab,
    setHomeTab,
    detailSheet,
    setDetailSheet,
    viewportRef,
    trackRef,
    dashboardData,
    settings,
    hasData,
    scrollToBillId,
    setScrollToBillId,
    currentMonthExpanded,
    setCurrentMonthExpanded,
    expandedEarlierMonth,
    setExpandedEarlierMonth,
    expandedPreviousMonth,
    setExpandedPreviousMonth,
    editingField,
    startEditingField,
    saveSettingsField,
    settingsStatus,
    dataStatus,
    refusedMessage,
    dismissRefused,
    setIsAddMenuOpen,
    isAddMenuOpen,
    setIsAddBillerOpen,
    setIsRemoveBillerOpen,
    setIsWithdrawOpen,
    setIsAddSubOpen,
    isAddBillerOpen,
    isRemoveBillerOpen,
    isWithdrawOpen,
    isAddSubOpen,
    reminders,
    editingReminder,
    setEditingReminder,
    editingNote,
    setEditingNote,
    showCloseMonthModal,
    setShowCloseMonthModal,
    pendingAutoRollover,
    showAutomaticRollover,
    dismissRollover,
    executeCloseMonth,
    rolloverTarget,
    rolloverCash,
    rolloverSummary,
    rolloverBills,
    closingMonth,
    rolloverError,
    isLastWeekOfMonth,
    getDaysUntilLastWeek,
    handleAmountUpdate,
    handleMarkAsPaid,
    handleUndoBill,
    handleDeleteBills,
    handleDeleteWithdrawal,
    handleIgnoreRenew,
    handleCancelSub,
    handleLogout,
    fetchDashboardData,
    getDisplayName,
    loading,
    netPosition,
    totalOutflows,
    progressPercent,
    remainingMondays,
  } = props;
  const { dueBills, dueSubscriptions, unpaidBills, unpaidAmount, urgencyMap } = dashboardData;
  const actionItemsDue = dueBills.length + dueSubscriptions.length;
  const firstDueBillId = dueBills[0]?.id ?? null;

  const projectedCash = useMemo(
    () => calculateProjectedCash(netPosition, remainingMondays, settings.weeklyBudget),
    [netPosition, remainingMondays, settings.weeklyBudget]
  );

  const reminderGroups = useMemo(() => groupReminders(reminders.reminders), [reminders.reminders]);
  const dueReminders = reminderGroups.due;
  const badges = { due: actionItemsDue, notes: dueReminders.length };
  const attentionCount = actionItemsDue + dueReminders.length;

  const attentionMessage = getAttentionMessage(dueBills, dueSubscriptions, dueReminders);

  useEffect(() => {
    if (activeTab !== 'due') {
      setBillsOverviewExpanded(false);
      return undefined;
    }

    if (!billsOverviewExpanded) return undefined;

    const collapseWhenClickingOutside = (event) => {
      if (billsOverviewRef.current && !billsOverviewRef.current.contains(event.target)) {
        setBillsOverviewExpanded(false);
      }
    };

    document.addEventListener('pointerdown', collapseWhenClickingOutside);
    return () => document.removeEventListener('pointerdown', collapseWhenClickingOutside);
  }, [activeTab, billsOverviewExpanded]);

  useEffect(() => {
    if (activeTab === 'due' && pendingBillFocusRef.current) {
      const billId = pendingBillFocusRef.current;
      pendingBillFocusRef.current = null;
      window.requestAnimationFrame(() => setScrollToBillId(billId));
    }

    if (activeTab === 'settings' && pendingSettingsEditRef.current) {
      const field = pendingSettingsEditRef.current;
      pendingSettingsEditRef.current = null;
      window.requestAnimationFrame(() => startEditingField(field));
    }
  }, [activeTab, setScrollToBillId, startEditingField]);

  const isMonthListExpanded = currentMonthExpanded || Boolean(expandedEarlierMonth);
  const { earlyRolloverMonth, earlyRolloverBills } = dashboardData;
  const earlierSections = earlyRolloverMonth
    ? [...dashboardData.earlierMonths, { month: earlyRolloverMonth, bills: earlyRolloverBills }]
    : dashboardData.earlierMonths;
  const countUnpaid = (bills) => bills.filter((bill) => bill.status !== 'Paid').length;

  const billActions = {
    onAmountUpdate: handleAmountUpdate,
    onMarkPaid: handleMarkAsPaid,
    onUndo: handleUndoBill,
    onDelete: handleDeleteBills,
    closedMonths: dashboardData.closedMonths,
    deletableIds: dashboardData.deletableIds,
  };
  const billyProps = {
    active: activeTab === 'active',
    status: billyStatus({
      hasData,
      hasBills: dashboardData.allBills.length > 0,
      unpaidCount: unpaidBills.length,
      dueSoonCount: dueBills.length,
    }),
  };
  const billListProps = {
    ...billActions,
    urgencyMap,
    scrollToBillId,
    onScrollComplete: () => setScrollToBillId(null),
  };

  const viewBills = () => {
    setDetailSheet(null);
    pendingBillFocusRef.current = firstDueBillId;
    navigateToTab('due');
    if (activeTab === 'due' && firstDueBillId) {
      pendingBillFocusRef.current = null;
      window.requestAnimationFrame(() => setScrollToBillId(firstDueBillId));
    }
  };

  const viewAttention = () => {
    if (actionItemsDue > 0) {
      viewBills();
      return;
    }
    setNotesView('reminders');
    navigateToTab('notes');
  };

  const editWeeklyBudget = () => {
    setDetailSheet(null);
    pendingSettingsEditRef.current = 'weeklyBudget';
    navigateToTab('settings');
    if (activeTab === 'settings') {
      pendingSettingsEditRef.current = null;
      window.requestAnimationFrame(() => startEditingField('weeklyBudget'));
    }
  };

  return (
    <div className={`app-shell${billyMoves ? '' : ' is-billy-still'}`}>
      {(dataStatus || refusedMessage) && (
        <div className="sync-status" role="status">
          {refusedMessage && (
            <p className="is-refused">{refusedMessage} <button type="button" onClick={dismissRefused}>OK</button></p>
          )}
          {dataStatus && <p>{dataStatus}</p>}
        </div>
      )}
      <div className="swipe-viewport" ref={viewportRef}>
        <div className="swipe-track" ref={trackRef}>
          <section className="app-page" aria-hidden={activeTab !== 'active'} inert={activeTab !== 'active'}>
            <div className="page-inner">
              <PageHeader
                title="Bill Tracker"
                eyebrow={`${dashboardData.appActiveMonth || 'Your finances'} · Hi, ${getDisplayName()}`}
                action={() => setIsAddMenuOpen(true)}
                actionLabel="Quick actions"
              />

              {attentionCount > 0 && (
                <button
                  className="notice-button"
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.blur();
                    viewAttention();
                  }}
                >
                  <AlertCircle size={18} aria-hidden="true" />
                  <span className="notice-copy">{attentionMessage}</span>
                </button>
              )}

              {isMonthListExpanded && homeTab === 'current' && (
                <BillyGreeting
                  compact
                  {...billyProps}
                  onOpenBills={viewBills}
                />
              )}

              <div className="metric-grid">
                <MetricCard label="Available cash" value={money(netPosition)} tone="positive" foot="Current balance" onClick={() => setDetailSheet('available')} />
                <MetricCard label="Month outflows" value={money(totalOutflows)} tone="negative" foot="Bills + withdrawals" onClick={() => setDetailSheet('outflows')} />
                <MetricCard label="Projected cash" value={money(projectedCash)} tone="warning" foot={`${money(settings.weeklyBudget)} every Monday`} onClick={() => setDetailSheet('projected')} />
                <MetricCard label="Unpaid bills" value={String(unpaidBills.length)} foot={`${money(unpaidAmount)} remaining`} progress={progressPercent} onClick={() => setDetailSheet('unpaid')} />
              </div>

              <SegmentedControl items={HOME_SEGMENTS} label="Home content" value={homeTab} onChange={setHomeTab} />

              {loading ? (
                <div className="empty-state"><div className="loading-spinner" aria-label="Loading" /></div>
              ) : homeTab === 'current' ? (
                <div className="content-stack">
                  {earlierSections.map(({ month, bills }) => (
                    <MonthSection
                      key={month}
                      title={month}
                      meta={`${countUnpaid(bills)} unpaid`}
                      expanded={expandedEarlierMonth === month}
                      onToggle={() => setExpandedEarlierMonth(expandedEarlierMonth === month ? null : month)}
                    >
                      <BillList bills={bills} {...billListProps} showTotal />
                    </MonthSection>
                  ))}
                  <MonthSection
                    title={dashboardData.appActiveMonth}
                    meta={`${countUnpaid(dashboardData.currentBills)} unpaid`}
                    expanded={currentMonthExpanded}
                    onToggle={() => setCurrentMonthExpanded(!currentMonthExpanded)}
                  >
                    <BillList bills={dashboardData.currentBills} {...billListProps} showTotal />
                  </MonthSection>
                  {!isMonthListExpanded && (
                    <BillyGreeting
                      {...billyProps}
                      onOpenBills={viewBills}
                    />
                  )}
                </div>
              ) : homeTab === 'upcoming' ? (
                dashboardData.upcomingMonth ? (
                  <MonthSection title={dashboardData.upcomingMonth} meta="Upcoming" expanded onToggle={() => {}}>
                    <BillList bills={dashboardData.upcomingBills} {...billActions} urgencyMap={urgencyMap} showTotal />
                  </MonthSection>
                ) : (
                  <EmptyState title="Nothing scheduled yet" detail="Next month's bills are generated automatically on the 15th." />
                )
              ) : (
                <div className="content-stack">
                  <div className="section-heading">
                    <h2>Subscriptions</h2>
                    <button className="section-action" type="button" onClick={() => setIsAddSubOpen(true)} data-no-swipe>+ Add</button>
                  </div>
                  {dashboardData.subscriptions.length ? (
                    <SubscriptionList subscriptions={dashboardData.subscriptions} onIgnoreRenew={handleIgnoreRenew} onCancelSub={handleCancelSub} />
                  ) : (
                    <EmptyState title="No subscriptions" detail="Add recurring services to track their next renewal." />
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="app-page" aria-hidden={activeTab !== 'due'} inert={activeTab !== 'due'}>
            <div className="page-inner">
              <PageHeader
                title="Bills"
                mascot="walk"
                mascotActive={activeTab === 'due'}
                action={() => setIsAddMenuOpen(true)}
                actionLabel="Quick actions"
              />
              <div className="action-row" data-no-swipe>
                <button className="action-button secondary" type="button" onClick={() => setIsRemoveBillerOpen(true)}><FileText size={17} /> Manage Billers</button>
                <button className="action-button" type="button" onClick={() => setIsWithdrawOpen(true)}><MinusCircle size={17} /> Withdraw Cash</button>
              </div>

              <div className="bills-overview" ref={billsOverviewRef}>
                <button
                  className="bills-highlight-card"
                  type="button"
                  aria-expanded={billsOverviewExpanded}
                  aria-controls="current-unpaid-bills"
                  onClick={() => setBillsOverviewExpanded((expanded) => !expanded)}
                  data-no-swipe
                >
                  <span className="bills-highlight-pill">
                    <span className="bills-highlight-count">{unpaidBills.length} unpaid</span>
                    <span className="bills-highlight-dot">·</span>
                    <span className="bills-highlight-amount">{money(unpaidAmount)} remaining</span>
                    <ChevronDown className={`bills-highlight-chevron${billsOverviewExpanded ? ' is-expanded' : ''}`} size={18} aria-hidden="true" />
                  </span>
                </button>

                {billsOverviewExpanded && (
                  <section className="surface bills-expanded-panel" id="current-unpaid-bills" aria-label="Unpaid bills">
                    <div className="bills-expanded-heading">
                      <strong>{unpaidBills.some((bill) => bill.month !== dashboardData.appActiveMonth) ? 'All unpaid bills' : dashboardData.appActiveMonth}</strong>
                      <span>{unpaidBills.length} unpaid</span>
                    </div>
                    <BillList bills={unpaidBills} {...billListProps} showDates />
                  </section>
                )}
              </div>

              {dueBills.length > 0 && (
                <section className="section-gap">
                  <div className="section-heading">
                    <h2>Bills due soon</h2>
                    <span className="accordion-meta">Overdue or within 7 days</span>
                  </div>
                  <div className="surface">
                    <BillList bills={dueBills} {...billListProps} showDates />
                  </div>
                </section>
              )}

              {dueSubscriptions.length > 0 && (
                <section className="section-gap">
                  <div className="section-heading">
                    <h2>Subscriptions renewing soon</h2>
                    <span className="accordion-meta">Within 5 days</span>
                  </div>
                  <div className="surface">
                    <SubscriptionList
                      subscriptions={dueSubscriptions}
                      onIgnoreRenew={handleIgnoreRenew}
                      onCancelSub={handleCancelSub}
                    />
                  </div>
                </section>
              )}

              {dueBills.length === 0 && dueSubscriptions.length === 0 && (
                <section className="section-gap">
                  <EmptyState
                    title="All caught up"
                    detail="No bills due in the next 7 days and no subscriptions renewing in the next 5 days."
                  />
                </section>
              )}
            </div>
          </section>

          <section className="app-page" aria-hidden={activeTab !== 'notes'} inert={activeTab !== 'notes'}>
            <div className="page-inner">
              <PageHeader
                title="Notes"
                mascot="write"
                mascotActive={activeTab === 'notes'}
                action={() => notesView === 'notes' ? setEditingNote({}) : setEditingReminder({})}
                actionLabel={notesView === 'notes' ? 'Write a note' : 'Add reminder'}
              />
              <SegmentedControl
                items={[
                  { id: 'notes', label: 'Notes' },
                  { id: 'reminders', label: dueReminders.length ? `Reminders (${dueReminders.length})` : 'Reminders' },
                ]}
                label="Notes and reminders"
                value={notesView}
                onChange={setNotesView}
              />
              {notesView === 'notes' ? (
                <NoteList
                  notes={reminderGroups.notes}
                  waitingIds={reminders.waitingIds}
                  tooLong={reminders.notesTooLong}
                  needsSetup={reminders.needsSetup}
                  onEdit={setEditingNote}
                  onAdd={() => setEditingNote({})}
                />
              ) : (
                <ReminderList
                  groups={reminderGroups}
                  needsSetup={reminders.needsSetup}
                  onComplete={reminders.complete}
                  onRestore={reminders.restore}
                  onEdit={setEditingReminder}
                  onAdd={() => setEditingReminder({})}
                />
              )}
            </div>
          </section>

          <section className="app-page" aria-hidden={activeTab !== 'cashLog'} inert={activeTab !== 'cashLog'}>
            <div className="page-inner">
              <PageHeader title="Activity" mascot="coin" mascotActive={activeTab === 'cashLog'} eyebrow="Cash flow and completed months" action={() => setIsWithdrawOpen(true)} actionLabel="Log a cash withdrawal" />
              <CashLog withdrawals={dashboardData.recentWithdrawals} closedMonths={dashboardData.closedMonths} onDelete={handleDeleteWithdrawal} />
              <section className="section-gap">
                <div className="section-heading"><h2>Previous bills</h2></div>
                <HistorySections
                  historyMonths={dashboardData.historyMonths}
                  expandedMonth={expandedPreviousMonth}
                  setExpandedMonth={setExpandedPreviousMonth}
                  billActions={billActions}
                />
              </section>
            </div>
          </section>

          <section className="app-page" aria-hidden={activeTab !== 'settings'} inert={activeTab !== 'settings'}>
            <div className="page-inner">
              <PageHeader title="Settings" mascot="ride" mascotActive={activeTab === 'settings'} eyebrow="Account and monthly plan" />
              <section className="settings-group">
                <p className="settings-caption">Starting funds</p>
                <div className="surface">
                  <SettingsMoneyRow field="savings" icon={Wallet} amount={settings.savings} onEdit={startEditingField} disabled={loading} />
                  <SettingsMoneyRow field="income" icon={Banknote} amount={settings.income} onEdit={startEditingField} disabled={loading} />
                </div>
              </section>
              <section className="settings-group">
                <p className="settings-caption">Cash forecast</p>
                <div className="surface">
                  <SettingsMoneyRow field="weeklyBudget" icon={CalendarDays} amount={settings.weeklyBudget} onEdit={startEditingField} disabled={loading} />
                </div>
                {settingsStatus && <p className="accordion-meta settings-status" role="status">{settingsStatus}</p>}
              </section>
              <section className="settings-group">
                <p className="settings-caption">Month end</p>
                <div className="surface">
                  <div className="settings-row">
                    <span><strong>Close and rollover</strong><br /><span className="accordion-meta">Carry available cash into next month</span></span>
                    <button className="settings-value" type="button" disabled={loading} onClick={() => setShowCloseMonthModal(true)}>Review ›</button>
                  </div>
                </div>
              </section>
              <section className="settings-group">
                <p className="settings-caption">Billy</p>
                <div className="surface">
                  <div className="settings-row">
                    <span><strong id="billy-motion-label">Animations</strong><br /><span className="accordion-meta">Walking, fetching and talking</span></span>
                    <button className="settings-switch" type="button" role="switch" aria-checked={billyMoves} aria-labelledby="billy-motion-label" onClick={toggleBillyMoves}><span /></button>
                  </div>
                </div>
              </section>
              <section className="settings-group">
                <p className="settings-caption">Account</p>
                <div className="surface">
                  <button className="accordion-header" type="button" onClick={handleLogout} data-no-swipe>
                    <span className="settings-label"><LogOut size={19} /> Sign Out</span>
                    <span style={{ color: 'var(--danger)' }}>›</span>
                  </button>
                </div>
              </section>
            </div>
          </section>
        </div>
      </div>

      <div className="tab-bar-wrap">
        <nav className="mobile-bottom-nav" aria-label="Main navigation" data-no-swipe>
          <span className="tab-selection-indicator" aria-hidden="true" />
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button className="tab-button" type="button" key={id} aria-current={activeTab === id ? 'page' : undefined} onClick={() => navigateToTab(id)}>
              <div style={{ position: 'relative', display: 'inline-flex' }}>
                <Icon aria-hidden="true" />
                {badges[id] > 0 && <span className="tab-badge">{badges[id]}</span>}
              </div>
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      <DetailSheet
        type={detailSheet}
        onClose={() => setDetailSheet(null)}
        onViewBills={viewBills}
        onEditBudget={editWeeklyBudget}
        data={{
          settings,
          summary: dashboardData.summary,
          netPosition,
          totalOutflows,
          unpaidAmount,
          openMonthOutflows: dashboardData.openMonthOutflows,
          unpaidCount: unpaidBills.length,
          actionItemsDue,
          remainingMondays,
        }}
      />

      {isAddMenuOpen && (
        <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setIsAddMenuOpen(false)}>
          <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="add-action-title" data-no-swipe>
            <div className="sheet-grabber" />
            <header className="sheet-header">
              <h2 id="add-action-title">Quick Actions</h2>
              <button className="sheet-cancel" type="button" onClick={() => setIsAddMenuOpen(false)}>Cancel</button>
            </header>
            <div className="sheet-body quick-actions">
              {[
                { label: 'Add Withdrawal', icon: MinusCircle, tone: 'danger', open: () => setIsWithdrawOpen(true) },
                { label: 'Add Biller', icon: Plus, open: () => setIsAddBillerOpen(true) },
                { label: 'Add Reminder', icon: Bell, open: () => setEditingReminder({}) },
                { label: 'Write a Note', icon: StickyNote, open: () => setEditingNote({}) },
              ].map(({ label, icon: Icon, tone, open }) => (
                <button
                  className="action-button secondary"
                  type="button"
                  key={label}
                  onClick={() => {
                    setIsAddMenuOpen(false);
                    open();
                  }}
                >
                  <Icon className={tone} size={20} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {isAddBillerOpen && (
        <AddBillerModal
          billingMonth={dashboardData.appActiveMonth || getCurrentMonthStr()}
          onClose={() => setIsAddBillerOpen(false)}
          onBillerAdded={fetchDashboardData}
        />
      )}
      {isRemoveBillerOpen && (
        <RemoveBillerModal
          bills={dashboardData.allBills}
          closedMonths={dashboardData.closedMonths}
          onClose={() => setIsRemoveBillerOpen(false)}
          onDeleteBills={handleDeleteBills}
          onBillerRemoved={fetchDashboardData}
        />
      )}
      {isWithdrawOpen && <WithdrawModal onClose={() => setIsWithdrawOpen(false)} onWithdraw={fetchDashboardData} />}
      {isAddSubOpen && <AddSubModal onClose={() => setIsAddSubOpen(false)} onSubAdded={fetchDashboardData} />}

      {editingReminder && (
        <ReminderSheet
          reminder={editingReminder}
          onClose={() => setEditingReminder(null)}
          onSave={reminders.save}
          onDelete={reminders.remove}
        />
      )}

      {editingNote && (
        <NoteSheet
          note={editingNote}
          onClose={() => setEditingNote(null)}
          onSave={reminders.saveNote}
          onDelete={reminders.remove}
        />
      )}

      {editingField && (
        <SettingsMoneyEditor
          key={editingField}
          field={editingField}
          amount={settings[editingField]}
          onCancel={() => startEditingField(null)}
          onSave={saveSettingsField}
        />
      )}

      {(showAutomaticRollover || showCloseMonthModal) && (
        <div className="sheet-backdrop">
          <section className="ios-sheet" role="dialog" aria-modal="true" aria-labelledby="close-month-title" data-no-swipe>
            <div className="sheet-grabber" />
            <header className="sheet-header">
              <h2 id="close-month-title">{rolloverTarget} rollover</h2>
              <button className="sheet-cancel" type="button" disabled={closingMonth} onClick={dismissRollover}>{pendingAutoRollover ? 'Later' : 'Cancel'}</button>
            </header>
            <div className="sheet-body">
              {dashboardData.earlyRolloverMonth && !pendingAutoRollover ? (
                <p className="settings-status">This month is already closed.</p>
              ) : pendingAutoRollover || isLastWeekOfMonth() ? (
                <>
                  <div>
                    {[
                      ['Savings balance', money(settings.savings)],
                      ['Monthly income', money(settings.income)],
                      ['Cash bills', `−${money(rolloverSummary.billsThisMonth)}`],
                      ['Cash withdrawals', `−${money(rolloverSummary.totalWithdrawn)}`],
                      ['Carry into savings', money(rolloverCash)],
                    ].map(([label, value]) => (
                      <div className="detail-row" key={label}><span>{label}</span><strong>{value}</strong></div>
                    ))}
                  </div>
                  <UnpaidBeforeClosing month={rolloverTarget} bills={rolloverBills} />
                  <p className="settings-status">Closing also resets monthly income to zero. It can’t be undone.</p>
                  {rolloverError && <p className="settings-editor-error" role="alert">{rolloverError}</p>}
                  <button className="primary-button" type="button" disabled={closingMonth || loading} onClick={executeCloseMonth}>
                    {closingMonth ? 'Closing…' : countUnpaid(rolloverBills) ? 'Mark all paid and close' : 'Close & rollover'}
                  </button>
                </>
              ) : (
                <p style={{ margin: 0, color: 'var(--text-muted)', lineHeight: 1.5 }}>Month-end rollover opens in {getDaysUntilLastWeek()} day{getDaysUntilLastWeek() === 1 ? '' : 's'}.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
