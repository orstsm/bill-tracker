import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../context/auth';
import { supabase } from '../lib/supabase';
import { isConnected } from '../lib/connection';
import { buildDashboardView } from '../lib/dashboardView';
import { getBillingMonth, getCurrentMonthStr, getRemainingMondays, withTimeout } from '../lib/utils';
import { cashPosition, DEFAULT_WEEKLY_BUDGET, formatMoney, resolveWeeklyBudget, summarizeMonth, toCentavos } from '../lib/money';
import { nextRenewal } from '../lib/subscriptionDates';
import { createWithdrawalQueue, deleteCashWithdrawal, isRolloverMarker, mergePendingWithdrawals, oldestOpenMonth } from '../lib/withdrawals';
import { readAllRows } from '../lib/dashboardQueries';
import { createBillWriter } from '../lib/billWrites';
import { clearRefused, describeRefused, readRefused } from '../lib/refusedChanges';
import { SETTINGS_FIELDS } from '../data/settingsFields';
import useSwipeNav from '../hooks/useSwipeNav';
import useReminders, { remindersCacheKey } from '../hooks/useReminders';
import IosDashboard from '../components/IosDashboard';
import { ensureUpcomingBills } from '../lib/recurringBills';

const TAB_ORDER = ['active', 'due', 'notes', 'cashLog', 'settings'];
const EMPTY_VIEW = buildDashboardView({});
const cacheKeyFor = (userId) => `offline_dashboard_data_${userId}`;

function readCachedData(userId) {
  try {
    return JSON.parse(localStorage.getItem(cacheKeyFor(userId)) || 'null');
  } catch {
    return null;
  }
}

async function readLiveData(userId) {
  if (!(await isConnected())) throw new Error('No usable connection');
  const signal = AbortSignal.timeout(8000);
  const readRows = (table, order) => readAllRows(() => {
    const query = supabase.from(table).select('*').eq('user_id', userId);
    if (order) query.order(order);
    return query.order('id', { ascending: false });
  }, signal);
  const [settings, bData, wData, subData, rbData] = await Promise.all([
    supabase.from('settings').select('*').eq('user_id', userId).maybeSingle().abortSignal(signal),
    readRows('bills'),
    readRows('withdrawals', 'date'),
    readRows('subscriptions', 'renewal_date'),
    readRows('recurring_bills'),
  ]);
  if (settings.error) throw settings.error;
  return { sData: settings.data, bData: await addMissingBills(userId, bData, wData, rbData), wData, subData, rbData };
}

// Stable ids make this safe to repeat from several devices at once.
async function addMissingBills(userId, bills, withdrawals, recurringBills) {
  if (!recurringBills.length) return bills;
  const thisMonth = getCurrentMonthStr();
  const closedEarly = withdrawals.some((entry) => isRolloverMarker(entry, thisMonth));
  // The app may not have been opened since the 15th of last month.
  const months = closedEarly ? [] : [thisMonth];
  if (closedEarly || new Date().getDate() >= 15) months.push(getBillingMonth(1));

  let result = bills;
  for (const month of months) {
    try {
      result = await withTimeout(ensureUpcomingBills(supabase, {
        userId, month, recurringBills, existingBills: result, inProgress: month === thisMonth,
      }), 6000);
    } catch (error) {
      console.warn(`Could not generate ${month} bills; keeping the existing list.`, error);
    }
  }
  return result;
}

// Shows edits that are still waiting to sync.
function withPendingEdits(bills, pendingEdits) {
  const edits = new Map();
  for (const { billId, payload } of pendingEdits) edits.set(billId, { ...edits.get(billId), ...payload });
  return bills.map((bill) => {
    const edit = edits.get(bill.id);
    if (!edit || bill.status === 'Paid') return bill;
    if (!bill.is_final) return { ...bill, ...edit };
    return edit.status === 'Paid' ? { ...bill, status: 'Paid', paid_date: edit.paid_date } : bill;
  });
}

export default function Dashboard() {
  const { user } = useAuth();
  const userId = user?.id;
  const isLiveRef = useRef(false);
  const fetchVersionRef = useRef(0);
  const syncingRef = useRef(false);
  const billWriter = useMemo(() => createBillWriter({ client: supabase, userId, isOnline: isConnected }), [userId]);
  const withdrawalQueue = useMemo(() => createWithdrawalQueue({ client: supabase, userId, isOnline: isConnected }), [userId]);
  const reminders = useReminders(userId);
  const invalidateDashboard = useCallback(() => { ++fetchVersionRef.current; }, []);

  const [activeTab, setActiveTab] = useState('active');
  const [homeTab, setHomeTab] = useState('current');
  const [detailSheet, setDetailSheet] = useState(null);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isAddBillerOpen, setIsAddBillerOpen] = useState(false);
  const [isRemoveBillerOpen, setIsRemoveBillerOpen] = useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isAddSubOpen, setIsAddSubOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null); // {} for a new one
  const [editingNote, setEditingNote] = useState(null); // {} for a new one

  // Expandable states (shared/mutually exclusive)
  const [currentMonthExpanded, setCurrentMonthExpanded] = useState(false);
  const [expandedEarlierMonth, setExpandedEarlierMonth] = useState(null);
  const [expandedPreviousMonth, setExpandedPreviousMonth] = useState(null);
  const [showCloseMonthModal, setShowCloseMonthModal] = useState(false);
  const [pendingAutoRollover, setPendingAutoRollover] = useState(null);
  const [dismissedRollover, setDismissedRollover] = useState(null);
  const [closingMonth, setClosingMonth] = useState(false);
  const [rolloverError, setRolloverError] = useState('');
  const closingMonthRef = useRef(false);

  const [editingField, setEditingField] = useState(null); // 'income', 'savings', or 'weeklyBudget'
  const [settingsStatus, setSettingsStatus] = useState('');
  const [dataStatus, setDataStatus] = useState('');
  const [refusedChanges, setRefusedChanges] = useState([]);

  // Data states
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({ income: 0, savings: 0, weeklyBudget: DEFAULT_WEEKLY_BUDGET });
  const [hasData, setHasData] = useState(false);
  const [scrollToBillId, setScrollToBillId] = useState(null);
  const [dashboardData, setDashboardData] = useState(EMPTY_VIEW);

  const switchTab = useCallback((tab) => {
    setActiveTab(tab);
    setIsAddMenuOpen((v) => v ? false : v);
    setIsAddBillerOpen((v) => v ? false : v);
    setIsRemoveBillerOpen((v) => v ? false : v);
    setIsWithdrawOpen((v) => v ? false : v);
    setIsAddSubOpen((v) => v ? false : v);
    setEditingReminder(null);
    setEditingNote(null);
    setShowCloseMonthModal((v) => v ? false : v);
  }, []);

  const showAutomaticRollover = Boolean(pendingAutoRollover && pendingAutoRollover !== dismissedRollover);
  const anyModalOpen = isAddMenuOpen || isAddBillerOpen || isRemoveBillerOpen || isWithdrawOpen || isAddSubOpen || showCloseMonthModal || showAutomaticRollover || Boolean(detailSheet || editingField || editingReminder || editingNote);
  const activeIndex = TAB_ORDER.indexOf(activeTab);
  const handleSwipeIndexChange = useCallback((index) => switchTab(TAB_ORDER[index]), [switchTab]);

  const { viewportRef, trackRef, scrollToIndex } = useSwipeNav({
    activeIndex,
    count: TAB_ORDER.length,
    onIndexChange: handleSwipeIndexChange,
    disabled: anyModalOpen,
  });

  const navigateToTab = useCallback((tab) => {
    const nextIndex = TAB_ORDER.indexOf(tab);
    if (nextIndex >= 0) scrollToIndex(nextIndex, false);
  }, [scrollToIndex]);

  const handleLogout = async () => {
    if (user?.id) {
      localStorage.removeItem(cacheKeyFor(user.id));
      localStorage.removeItem(remindersCacheKey(user.id));
    }
    localStorage.removeItem('bill_tracker_last_user');
    localStorage.removeItem('offline_dashboard_data');
    await supabase.auth.signOut();
  };

  const showData = useCallback(({ sData, bData, wData, subData, rbData }) => {
    const pendingWithdrawals = withdrawalQueue.pending();
    const pendingBills = billWriter.pending();
    const { withdrawals, pendingClosedCentavos } = mergePendingWithdrawals(wData || [], pendingWithdrawals);
    const bills = withPendingEdits(bData || [], pendingBills);

    setSettings({
      income: toCentavos(sData?.monthly_income) / 100,
      savings: (toCentavos(sData?.savings_account_balance) - pendingClosedCentavos) / 100,
      weeklyBudget: resolveWeeklyBudget(sData?.weekly_budget, localStorage.getItem(`weekly_budget:${userId}`)),
    });
    setDashboardData(buildDashboardView({ bills, withdrawals, subscriptions: subData || [], recurringBills: rbData || [] }));
    setRefusedChanges(readRefused(localStorage, userId));
    return { rolloverMonth: oldestOpenMonth(bills, withdrawals), hasPendingChanges: pendingWithdrawals.length + pendingBills.length > 0 };
  }, [userId, billWriter, withdrawalQueue]);

  const fetchDashboardData = useCallback(async () => {
    if (!userId) return;
    const requestVersion = ++fetchVersionRef.current;
    try {
      let data = null;
      try {
        data = await readLiveData(userId);
      } catch (error) {
        console.warn('Live fetch failed or timed out, falling back to the saved copy', error);
      }
      if (requestVersion !== fetchVersionRef.current) return;

      isLiveRef.current = Boolean(data);
      if (data) {
        try {
          localStorage.setItem(cacheKeyFor(userId), JSON.stringify(data));
        } catch (error) {
          console.warn('Could not cache the dashboard', error);
        }
      }
      const saved = data ? null : readCachedData(userId);
      const { rolloverMonth, hasPendingChanges } = showData(data || saved || {});
      setHasData(Boolean(data || saved));
      setPendingAutoRollover(rolloverMonth);
      if (hasPendingChanges) setDataStatus('Changes saved on this device. Sync pending.');
      else if (data) setDataStatus('');
      else setDataStatus(saved ? 'Showing data saved on this device.' : 'Connect to load your account data.');
    } catch (error) {
      console.error('Error fetching data:', error);
      if (requestVersion === fetchVersionRef.current) setDataStatus('Could not load current data.');
    } finally {
      if (requestVersion === fetchVersionRef.current) setLoading(false);
    }
  }, [userId, showData]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;

    const syncAndRefresh = async () => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      try {
        await withdrawalQueue.flush(() => active);
        await billWriter.flush(() => active);
      } catch (error) {
        console.warn('Background sync failed; preserving the offline queue.', error);
      } finally {
        syncingRef.current = false;
        if (active) fetchDashboardData();
      }
    };

    // Show the copy saved on this device at once, then replace it with live data.
    const saved = readCachedData(userId);
    if (saved) {
      try {
        showData(saved);
        setHasData(true);
        setLoading(false);
      } catch (error) {
        console.warn('Could not show the saved copy', error);
      }
    }
    const initialLoad = window.setTimeout(syncAndRefresh, 0);

    // A weak signal can recover without any event from the browser.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'TOKEN_REFRESHED' && !isLiveRef.current) window.setTimeout(syncAndRefresh, 0);
    });
    window.addEventListener('online', syncAndRefresh);
    window.addEventListener('focus', syncAndRefresh);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      invalidateDashboard();
      subscription.unsubscribe();
      window.removeEventListener('online', syncAndRefresh);
      window.removeEventListener('focus', syncAndRefresh);
    };
  }, [userId, billWriter, withdrawalQueue, fetchDashboardData, showData, invalidateDashboard]);

  const handleAmountUpdate = async (billId, newAmount, isFinal = false) => {
    try {
      const outcome = await billWriter.save(billId, {
        amount: newAmount,
        ...(isFinal && { is_final: true, final_date: new Date().toISOString() }),
      });
      if (outcome === 'rejected') {
        alert('Could not update this bill. Check your session and try again.');
        return;
      }
      if (outcome === 'changed') alert('This bill changed on another device. The list will refresh.');
      fetchDashboardData();
    } catch (e) {
      console.error("Failed to update amount", e);
      alert('Could not save this bill amount on this device.');
    }
  };

  const announceAllBillsPaid = async () => {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return;
    await fetch('/api/telegram', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        message: `🎉 All <b>${dashboardData.appActiveMonth}</b> bills have been paid!\n\nYour total available cash is <b>${formatMoney(netPosition)}</b>.\n\nCheck the app to review!`
      })
    });
  };

  const handleMarkAsPaid = async (billId) => {
    try {
      const outcome = await billWriter.save(billId, { status: 'Paid', paid_date: new Date().toISOString() });
      if (outcome === 'rejected') {
        alert('Could not update this bill. Check your session and try again.');
        return;
      }
      // Was this the last unpaid bill?
      const unpaidCurrent = dashboardData.currentBills.filter(b => b.status !== 'Paid');
      if (outcome === 'saved' && unpaidCurrent.length === 1 && unpaidCurrent[0].id === billId) {
        announceAllBillsPaid().catch(console.error);
      }
      fetchDashboardData();
    } catch (e) {
      console.error("Failed to mark as paid", e);
      alert('Could not save this payment on this device.');
    }
  };

  const handleUndoBill = async (billId, field) => {
    const outcome = await billWriter.undo(billId, field);
    if (outcome === 'offline') alert('Reconnect and let your changes sync, then try again.');
    if (outcome === 'rejected') alert('Could not update this bill. Check your connection and try again.');
    if (outcome === 'changed') alert('This bill changed on another device. The list will refresh.');
    fetchDashboardData();
  };

  // Resolves to true once the bills are gone.
  const handleDeleteBills = async (billIds) => {
    if (!(await isConnected())) {
      alert('Reconnect to delete bills.');
      return false;
    }
    const { error } = await supabase.from('bills').delete().in('id', billIds).eq('user_id', userId)
      .or('status.neq.Paid,status.is.null').abortSignal(AbortSignal.timeout(8000));
    if (error) {
      console.error('Could not delete the bills', error);
      alert('Could not delete these bills. Check your connection and try again.');
      return false;
    }
    fetchDashboardData();
    return true;
  };

  const handleDeleteWithdrawal = async (entry) => {
    if (syncingRef.current) {
      alert('Your changes are syncing. Try again in a moment.');
      return;
    }
    if (!withdrawalQueue.remove(entry.id)) {
      if (!(await isConnected())) {
        alert('Reconnect to delete this withdrawal.');
        return;
      }
      const outcome = await deleteCashWithdrawal(supabase, userId, entry);
      if (outcome === 'closed') alert(`${entry.month} was closed on another device, so its withdrawals can no longer change.`);
      if (outcome === 'failed') alert('Could not delete this withdrawal. Check your connection and try again.');
    }
    fetchDashboardData();
  };

  const dismissRefused = () => {
    clearRefused(localStorage, userId);
    setRefusedChanges([]);
  };

  const handleIgnoreRenew = async (sub) => {
    try {
      if (!(await isConnected())) {
        alert("You must be online to update subscriptions.");
        return;
      }
      const { renewalDate, anchorDay } = nextRenewal(sub.renewal_date, sub.cycle, sub.renewal_anchor_day);
      const { data, error } = await supabase.from('subscriptions')
        .update({ renewal_date: renewalDate, renewal_anchor_day: anchorDay })
        .eq('id', sub.id)
        .eq('renewal_date', sub.renewal_date)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) alert('This subscription changed on another device. The list will refresh.');
      fetchDashboardData();
    } catch (e) {
      console.error("Failed to renew subscription", e);
      alert("Failed to update subscription");
    }
  };

  const handleCancelSub = async (sub) => {
    try {
      if (!(await isConnected())) {
        alert("You must be online to cancel subscriptions.");
        return;
      }
      const { error } = await supabase.from('subscriptions').delete().eq('id', sub.id);
      if (error) throw error;
      fetchDashboardData();
    } catch (e) {
      console.error("Failed to cancel subscription", e);
      alert("Failed to cancel subscription");
    }
  };

  const saveSettingsField = async (field, amount) => {
    if (!(await isConnected())) throw new Error('Reconnect to save this amount.');

    const { column } = SETTINGS_FIELDS[field];
    const { data, error } = await supabase.from('settings')
      .upsert({ user_id: userId, [column]: amount }, { onConflict: 'user_id', defaultToNull: false })
      .select(column)
      .single()
      .abortSignal(AbortSignal.timeout(8000));
    const localOnly = field === 'weeklyBudget' && ['PGRST204', '42703'].includes(error?.code);
    if (error && !localOnly) {
      console.error('Failed to save settings', error);
      throw new Error('Could not confirm the save. Check your connection and try again.');
    }

    const savedAmount = localOnly ? amount : toCentavos(data[column]) / 100;
    try {
      if (field === 'weeklyBudget') localStorage.setItem(`weekly_budget:${userId}`, String(savedAmount));
      if (!localOnly) {
        const cacheKey = cacheKeyFor(userId);
        const cache = readCachedData(userId) || {};
        localStorage.setItem(cacheKey, JSON.stringify({ ...cache, sData: { ...cache.sData, [column]: savedAmount } }));
      }
    } catch (cause) {
      if (localOnly) throw new Error('Could not save the weekly budget on this device.');
      console.warn('Could not update the settings cache', cause);
    }
    invalidateDashboard();
    setSettings(previous => ({ ...previous, [field]: savedAmount }));
    setSettingsStatus(localOnly ? 'Weekly budget saved on this device only.' : '');
  };

  const isLastWeekOfMonth = () => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return now.getDate() >= (lastDay - 6); // last 7 days of the month
  };

  const getDaysUntilLastWeek = () => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const lastWeekStart = lastDay - 6;
    return lastWeekStart - now.getDate();
  };

  const rolloverTarget = pendingAutoRollover || getCurrentMonthStr();
  const rolloverBills = rolloverTarget === dashboardData.appActiveMonth
    ? dashboardData.currentBills
    : dashboardData.historyMonths[rolloverTarget] || [];
  const rolloverSummary = summarizeMonth(rolloverBills, dashboardData.recentWithdrawals[rolloverTarget]?.logs || []);
  const rolloverCash = cashPosition(settings, rolloverSummary).netPosition;

  const executeCloseMonth = async () => {
    if (closingMonthRef.current) return;
    if (!navigator.onLine) {
      setRolloverError('Reconnect to close the month.');
      return;
    }
    if (billWriter.pending().length > 0 || withdrawalQueue.pending().length > 0) {
      setRolloverError('Wait for the pending changes on this device to sync before closing.');
      return;
    }
    closingMonthRef.current = true;
    setClosingMonth(true);
    setRolloverError('');
    try {
      const { error } = await supabase.rpc('close_billing_month', {
        p_target_month: rolloverTarget,
        p_expected_savings: rolloverCash,
      }).abortSignal(AbortSignal.timeout(10000));

      if (error) {
        console.error('Could not close the month', error);
        if (error.code === '40001') {
          await fetchDashboardData();
          setRolloverError('The totals changed. Review the refreshed amount before confirming again.');
        } else if (error.code === 'PGRST202') {
          setRolloverError('Month-end rollover needs the latest database update.');
        } else {
          setRolloverError('Could not confirm the rollover. Check your connection and try again.');
        }
        return;
      }

      setShowCloseMonthModal(false);
      setPendingAutoRollover(null);
      await fetchDashboardData();
    } catch (error) {
      console.error('Could not close the month', error);
      setRolloverError('Could not confirm the rollover. Check your connection and try again.');
    } finally {
      closingMonthRef.current = false;
      setClosingMonth(false);
    }
  };

  const getDisplayName = () => {
    const email = user?.email || '';
    const local = email.split('@')[0] || '';
    // Use the last segment after dots (e.g. iim.orestes -> Orestes)
    const parts = local.split('.');
    const name = parts[parts.length - 1];
    return name.charAt(0).toUpperCase() + name.slice(1);
  };

  const { summary, unpaidBills } = dashboardData;
  const { netPosition, totalOutflows } = cashPosition(settings, summary, dashboardData.openMonthOutflows);
  const billCount = summary.countPaid + unpaidBills.length;
  const progressPercent = billCount > 0 ? (summary.countPaid / billCount) * 100 : 0;

  const remainingMondays = getRemainingMondays(dashboardData.appActiveMonth);

  return (
    <IosDashboard
      activeTab={activeTab}
      navigateToTab={navigateToTab}
      homeTab={homeTab}
      setHomeTab={setHomeTab}
      detailSheet={detailSheet}
      setDetailSheet={setDetailSheet}
      viewportRef={viewportRef}
      trackRef={trackRef}
      dashboardData={dashboardData}
      settings={settings}
      hasData={hasData}
      scrollToBillId={scrollToBillId}
      setScrollToBillId={setScrollToBillId}
      currentMonthExpanded={currentMonthExpanded}
      setCurrentMonthExpanded={setCurrentMonthExpanded}
      expandedEarlierMonth={expandedEarlierMonth}
      setExpandedEarlierMonth={setExpandedEarlierMonth}
      expandedPreviousMonth={expandedPreviousMonth}
      setExpandedPreviousMonth={setExpandedPreviousMonth}
      editingField={editingField}
      startEditingField={setEditingField}
      saveSettingsField={saveSettingsField}
      settingsStatus={settingsStatus}
      dataStatus={dataStatus}
      refusedMessage={refusedChanges.length ? describeRefused(refusedChanges, dashboardData.allBills, formatMoney) : ''}
      dismissRefused={dismissRefused}
      setIsAddMenuOpen={setIsAddMenuOpen}
      isAddMenuOpen={isAddMenuOpen}
      setIsAddBillerOpen={setIsAddBillerOpen}
      setIsRemoveBillerOpen={setIsRemoveBillerOpen}
      setIsWithdrawOpen={setIsWithdrawOpen}
      setIsAddSubOpen={setIsAddSubOpen}
      isAddBillerOpen={isAddBillerOpen}
      isRemoveBillerOpen={isRemoveBillerOpen}
      isWithdrawOpen={isWithdrawOpen}
      isAddSubOpen={isAddSubOpen}
      reminders={reminders}
      editingReminder={editingReminder}
      setEditingReminder={setEditingReminder}
      editingNote={editingNote}
      setEditingNote={setEditingNote}
      showCloseMonthModal={showCloseMonthModal}
      setShowCloseMonthModal={setShowCloseMonthModal}
      showAutomaticRollover={showAutomaticRollover}
      dismissRollover={() => {
        setRolloverError('');
        setDismissedRollover(pendingAutoRollover);
        setShowCloseMonthModal(false);
      }}
      pendingAutoRollover={pendingAutoRollover}
      executeCloseMonth={executeCloseMonth}
      rolloverTarget={rolloverTarget}
      rolloverCash={rolloverCash}
      rolloverSummary={rolloverSummary}
      rolloverBills={rolloverBills}
      closingMonth={closingMonth}
      rolloverError={rolloverError}
      isLastWeekOfMonth={isLastWeekOfMonth}
      getDaysUntilLastWeek={getDaysUntilLastWeek}
      handleAmountUpdate={handleAmountUpdate}
      handleMarkAsPaid={handleMarkAsPaid}
      handleUndoBill={handleUndoBill}
      handleDeleteBills={handleDeleteBills}
      handleDeleteWithdrawal={handleDeleteWithdrawal}
      handleIgnoreRenew={handleIgnoreRenew}
      handleCancelSub={handleCancelSub}
      handleLogout={handleLogout}
      fetchDashboardData={fetchDashboardData}
      getDisplayName={getDisplayName}
      loading={loading}
      netPosition={netPosition}
      totalOutflows={totalOutflows}
      progressPercent={progressPercent}
      remainingMondays={remainingMondays}
    />
  );
}
