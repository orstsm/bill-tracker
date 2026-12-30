import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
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
  Wallet,
} from 'lucide-react';
import BillList from './BillList';
import SubscriptionList from './SubscriptionList';
import AddBillerModal from './AddBillerModal';
import RemoveBillerModal from './RemoveBillerModal';
import WithdrawModal from './WithdrawModal';
import AddSubModal from './AddSubModal';
import BillyGreeting from './BillyGreeting';
import HeaderMascot from './HeaderMascot';
import useBillyMotion from '../hooks/useBillyMotion';
import ReminderList from './ReminderList';
import ReminderSheet from './ReminderSheet';
import SettingsMoneyEditor from './SettingsMoneyEditor';
import { SETTINGS_FIELDS } from '../data/settingsFields';
import { billTotals, formatMoney as money } from '../lib/money';
import { isReminderDue } from '../lib/reminders';
import { calculateProjectedCash, getCurrentMonthStr, sortMonthsDescending, parseDueDateLogic } from '../lib/utils';
import useVisualViewport from '../hooks/useVisualViewport';

const CashLog = lazy(() => import('./CashLog'));

const NAV_ITEMS = [
  { id: 'active', label: 'Home', icon: Home },
  { id: 'due', label: 'Bills', icon: AlertCircle },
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
        ['Amount remaining', money(data.remainingThisMonth)],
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

function HistorySections({ historyMonths, expandedMonth, setExpandedMonth, onAmountUpdate, onMarkPaid }) {
  const months = sortMonthsDescending(Object.keys(historyMonths || {}));
  if (!months.length) return <EmptyState title="No previous bills" detail="Closed months will appear here." />;
  return (
    <div className="content-stack">
      {months.map((month) => {
        const expanded = expandedMonth === month;
        const { total } = billTotals(historyMonths[month]);
        return (
          <MonthSection
            key={month}
            title={month}
            meta={`Paid ${money(total)}`}
            expanded={expanded}
            onToggle={() => setExpandedMonth(expanded ? null : month)}
          >
            <BillList bills={historyMonths[month]} onAmountUpdate={onAmountUpdate} onMarkPaid={onMarkPaid} isHistory showTotal />
          </MonthSection>
        );
      })}
    </div>
  );
}

export default function IosDashboard(props) {
  useVisualViewport();
  const [billsOverviewExpanded, setBillsOverviewExpanded] = useState(false);
  const billsOverviewRef = useRef(null);
  const pendingBillFocusRef = useRef(null);
  const pendingSettingsEditRef = useRef(null);
  const billySpokenRef = useRef(false);
  const [billyMoves, toggleBillyMoves] = useBillyMotion();
  const [billsView, setBillsView] = useState('bills');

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
    actionItemsDue,
    firstDueBillId,
    urgencyMap,
    scrollToBillId,
    setScrollToBillId,
    currentMonthExpanded,
    setCurrentMonthExpanded,
    earlyRolloverExpanded,
    setEarlyRolloverExpanded,
    expandedPreviousMonth,
    setExpandedPreviousMonth,
    editingField,
    startEditingField,
    saveSettingsField,
    settingsStatus,
    dataStatus,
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
    showCloseMonthModal,
    setShowCloseMonthModal,
    pendingAutoRollover,
    showAutomaticRollover,
    dismissRollover,
    executeCloseMonth,
    rolloverTarget,
    rolloverCash,
    rolloverSummary,
    closingMonth,
    rolloverError,
    isLastWeekOfMonth,
    getDaysUntilLastWeek,
    handleAmountUpdate,
    handleMarkAsPaid,
    handleIgnoreRenew,
    handleCancelSub,
    handleLogout,
    fetchDashboardData,
    getDisplayName,
    loading,
    netPosition,
    totalOutflows,
    remainingThisMonth,
    progressPercent,
    unpaidActiveCount,
    remainingMondays,
  } = props;

  const projectedCash = useMemo(
    () => calculateProjectedCash(netPosition, remainingMondays, settings.weeklyBudget),
    [netPosition, remainingMondays, settings.weeklyBudget]
  );

  const dueReminders = useMemo(
    () => reminders.reminders.filter((reminder) => isReminderDue(reminder)),
    [reminders.reminders]
  );
  const attentionCount = actionItemsDue + dueReminders.length;

  const { urgentBills, dueSubscriptions, unpaidCurrentBills } = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const _dueBills = dashboardData.currentBills.filter((bill) => {
      if (bill.status === 'Paid') return false;
      const dueDate = parseDueDateLogic(bill.due_date, dashboardData.appActiveMonth);
      if (!dueDate) return false;
      const target = new Date(dueDate);
      target.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return diffDays <= 7;
    });

    const _dueRolloverBills = (dashboardData.earlyRolloverBills || []).filter((bill) => {
      if (bill.status === 'Paid') return false;
      const dueDate = parseDueDateLogic(bill.due_date, dashboardData.earlyRolloverMonth);
      if (!dueDate) return false;
      const target = new Date(dueDate);
      target.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return diffDays <= 7;
    });

    const _urgentBills = [..._dueRolloverBills, ..._dueBills];

    const _dueSubscriptions = (dashboardData.subscriptions || []).filter((sub) => {
      if (sub.status !== 'Active' || !sub.renewal_date) return false;
      const renewal = new Date(sub.renewal_date);
      renewal.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((renewal.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return diffDays <= 5;
    });

    const _unpaidCurrentBills = dashboardData.currentBills.filter((bill) => bill.status !== 'Paid');

    return {
      urgentBills: _urgentBills,
      dueSubscriptions: _dueSubscriptions,
      unpaidCurrentBills: _unpaidCurrentBills,
    };
  }, [dashboardData]);
  const attentionMessage = getAttentionMessage(urgentBills, dueSubscriptions, dueReminders);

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

  const isMonthListExpanded = currentMonthExpanded || earlyRolloverExpanded;

  const billListProps = {
    onAmountUpdate: handleAmountUpdate,
    onMarkPaid: handleMarkAsPaid,
    urgencyMap,
    scrollToBillId,
    onScrollComplete: () => setScrollToBillId(null),
  };

  const viewBills = () => {
    setDetailSheet(null);
    setBillsView('bills');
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
    setBillsView('reminders');
    navigateToTab('due');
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
      {dataStatus && <p className="sync-status" role="status">{dataStatus}</p>}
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
                  active={activeTab === 'active'}
                  spokenRef={billySpokenRef}
                  unpaidCount={unpaidActiveCount}
                  onOpenBills={viewBills}
                />
              )}

              <div className="metric-grid">
                <MetricCard label="Available cash" value={money(netPosition)} tone="positive" foot="Current balance" onClick={() => setDetailSheet('available')} />
                <MetricCard label="Month outflows" value={money(totalOutflows)} tone="negative" foot="Bills + withdrawals" onClick={() => setDetailSheet('outflows')} />
                <MetricCard label="Projected cash" value={money(projectedCash)} tone="warning" foot={`${money(settings.weeklyBudget)} every Monday`} onClick={() => setDetailSheet('projected')} />
                <MetricCard label="Unpaid bills" value={String(unpaidActiveCount)} foot={`${money(remainingThisMonth)} remaining`} progress={progressPercent} onClick={() => setDetailSheet('unpaid')} />
              </div>

              <SegmentedControl items={HOME_SEGMENTS} label="Home content" value={homeTab} onChange={setHomeTab} />

              {loading ? (
                <div className="empty-state"><div className="loading-spinner" aria-label="Loading" /></div>
              ) : homeTab === 'current' ? (
                <div className="content-stack">
                  {dashboardData.earlyRolloverMonth && (
                    <MonthSection
                      title={dashboardData.earlyRolloverMonth}
                      meta={`${dashboardData.earlyRolloverBills.filter((bill) => bill.status !== 'Paid').length} unpaid`}
                      expanded={earlyRolloverExpanded}
                      onToggle={() => setEarlyRolloverExpanded(!earlyRolloverExpanded)}
                    >
                      <BillList bills={dashboardData.earlyRolloverBills} {...billListProps} showTotal />
                    </MonthSection>
                  )}
                  <MonthSection
                    title={dashboardData.appActiveMonth}
                    meta={`${unpaidActiveCount} unpaid`}
                    expanded={currentMonthExpanded}
                    onToggle={() => setCurrentMonthExpanded(!currentMonthExpanded)}
                  >
                    <BillList bills={dashboardData.currentBills} {...billListProps} showTotal />
                  </MonthSection>
                  {!isMonthListExpanded && (
                    <BillyGreeting
                      active={activeTab === 'active'}
                      spokenRef={billySpokenRef}
                      unpaidCount={unpaidActiveCount}
                      onOpenBills={viewBills}
                    />
                  )}
                </div>
              ) : homeTab === 'upcoming' ? (
                dashboardData.upcomingMonth ? (
                  <MonthSection title={dashboardData.upcomingMonth} meta="Upcoming" expanded onToggle={() => {}}>
                    <BillList bills={dashboardData.upcomingBills} onAmountUpdate={handleAmountUpdate} onMarkPaid={handleMarkAsPaid} showTotal />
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
                action={() => billsView === 'reminders' ? setEditingReminder({}) : setIsAddMenuOpen(true)}
                actionLabel={billsView === 'reminders' ? 'Add reminder' : 'Quick actions'}
              />
              <SegmentedControl
                items={[
                  { id: 'bills', label: 'Bills' },
                  { id: 'reminders', label: dueReminders.length ? `Reminders (${dueReminders.length})` : 'Reminders' },
                ]}
                label="Bills and reminders"
                value={billsView}
                onChange={setBillsView}
              />
              {billsView === 'reminders' ? (
                <ReminderList
                  reminders={reminders.reminders}
                  needsSetup={reminders.needsSetup}
                  onComplete={reminders.complete}
                  onRestore={reminders.restore}
                  onEdit={setEditingReminder}
                  onAdd={() => setEditingReminder({})}
                />
              ) : (
                <>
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
                        <span className="bills-highlight-count">{unpaidActiveCount} unpaid</span>
                        <span className="bills-highlight-dot">·</span>
                        <span className="bills-highlight-amount">{money(remainingThisMonth)} remaining</span>
                        <ChevronDown className={`bills-highlight-chevron${billsOverviewExpanded ? ' is-expanded' : ''}`} size={18} aria-hidden="true" />
                      </span>
                    </button>

                    {billsOverviewExpanded && (
                      <section className="surface bills-expanded-panel" id="current-unpaid-bills" aria-label={`${dashboardData.appActiveMonth} unpaid bills`}>
                        <div className="bills-expanded-heading">
                          <strong>{dashboardData.appActiveMonth}</strong>
                          <span>{unpaidCurrentBills.length} unpaid</span>
                        </div>
                        <BillList bills={unpaidCurrentBills} {...billListProps} />
                      </section>
                    )}
                  </div>

                  {urgentBills.length > 0 && (
                    <section className="section-gap">
                      <div className="section-heading">
                        <h2>Bills due soon</h2>
                        <span className="accordion-meta">Within 7 days</span>
                      </div>
                      <div className="surface">
                        <BillList bills={urgentBills} {...billListProps} />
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

                  {urgentBills.length === 0 && dueSubscriptions.length === 0 && (
                    <section className="section-gap">
                      <EmptyState
                        title="All caught up"
                        detail="No bills due in the next 7 days and no subscriptions renewing in the next 5 days."
                      />
                    </section>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="app-page" aria-hidden={activeTab !== 'cashLog'} inert={activeTab !== 'cashLog'}>
            <div className="page-inner">
              <PageHeader title="Activity" mascot="coin" mascotActive={activeTab === 'cashLog'} eyebrow="Cash flow and completed months" action={() => setIsWithdrawOpen(true)} actionLabel="Log a cash withdrawal" />
              <Suspense fallback={<div className="surface empty-state"><div className="loading-spinner" aria-label="Loading activity" /></div>}>
                <CashLog withdrawals={dashboardData.recentWithdrawals} />
              </Suspense>
              <section className="section-gap">
                <div className="section-heading"><h2>Previous bills</h2></div>
                <HistorySections
                  historyMonths={dashboardData.historyMonths}
                  expandedMonth={expandedPreviousMonth}
                  setExpandedMonth={setExpandedPreviousMonth}
                  onAmountUpdate={handleAmountUpdate}
                  onMarkPaid={handleMarkAsPaid}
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
                {id === 'due' && attentionCount > 0 && (
                  <span className="tab-badge">{attentionCount}</span>
                )}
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
          remainingThisMonth,
          unpaidCount: unpaidActiveCount,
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
          onBillerAdded={() => fetchDashboardData(true)}
        />
      )}
      {isRemoveBillerOpen && <RemoveBillerModal onClose={() => setIsRemoveBillerOpen(false)} onBillerRemoved={() => fetchDashboardData(true)} />}
      {isWithdrawOpen && <WithdrawModal onClose={() => setIsWithdrawOpen(false)} onWithdraw={() => fetchDashboardData(true)} />}
      {isAddSubOpen && <AddSubModal onClose={() => setIsAddSubOpen(false)} onSubAdded={() => fetchDashboardData(true)} />}

      {editingReminder && (
        <ReminderSheet
          reminder={editingReminder}
          onClose={() => setEditingReminder(null)}
          onSave={reminders.save}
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
                  <p className="settings-status">Closing marks the remaining bills paid and resets monthly income.</p>
                  {rolloverError && <p className="settings-editor-error" role="alert">{rolloverError}</p>}
                  <button className="primary-button" type="button" disabled={closingMonth || loading} onClick={executeCloseMonth}>
                    {closingMonth ? 'Closing…' : 'Close & rollover'}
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
