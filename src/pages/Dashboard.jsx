import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/auth';
import { supabase } from '../lib/supabase';
import { getBillingMonth, getCurrentMonthStr, getNextMonthStr, parseDueDateLogic, withTimeout, getRemainingMondays } from '../lib/utils';
import { cashPosition, DEFAULT_WEEKLY_BUDGET, formatMoney, resolveWeeklyBudget, summarizeMonth, toCentavos } from '../lib/money';
import { nextRenewal } from '../lib/subscriptionDates';
import { isRolloverMarker, mergePendingWithdrawals, writeCashWithdrawal } from '../lib/withdrawals';
import { readAllRows, writeUnpaidBill } from '../lib/dashboardQueries';
import { SETTINGS_FIELDS } from '../data/settingsFields';
import useSwipeNav from '../hooks/useSwipeNav';
import IosDashboard from '../components/IosDashboard';
import { ensureUpcomingBills, reconcileBillPlaceholders } from '../lib/recurringBills';

const TAB_ORDER = ['active', 'due', 'cashLog', 'settings'];

export default function Dashboard() {
  const { user } = useAuth();
  const userId = user?.id;
  const hasLoadedDashboardRef = useRef(false);
  const fetchVersionRef = useRef(0);
  const syncingRef = useRef(false);
  const invalidateDashboard = useCallback(() => { ++fetchVersionRef.current; }, []);

  const [activeTab, setActiveTab] = useState('active');
  const [homeTab, setHomeTab] = useState('current');
  const [detailSheet, setDetailSheet] = useState(null);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isAddBillerOpen, setIsAddBillerOpen] = useState(false);
  const [isRemoveBillerOpen, setIsRemoveBillerOpen] = useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isAddSubOpen, setIsAddSubOpen] = useState(false);

  // Expandable states (shared/mutually exclusive)
  const [currentMonthExpanded, setCurrentMonthExpanded] = useState(false);
  const [earlyRolloverExpanded, setEarlyRolloverExpanded] = useState(false);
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

  // Data states
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({ income: 0, savings: 0, weeklyBudget: DEFAULT_WEEKLY_BUDGET });
  const [actionItemsDue, setActionItemsDue] = useState(0);
  const [urgencyMap, setUrgencyMap] = useState({}); // { billId: 'warn3' | 'warn7' }
  const [firstDueBillId, setFirstDueBillId] = useState(null);
  const [scrollToBillId, setScrollToBillId] = useState(null);
  const [dashboardData, setDashboardData] = useState({
    appActiveMonth: '',
    earlyRolloverMonth: null,
    earlyRolloverBills: [],
    upcomingMonth: null,
    currentBills: [],
    upcomingBills: [],
    subscriptions: [],
    historyMonths: {},
    recentWithdrawals: {},
    summary: {
      billsThisMonth: 0,
      paidThisMonth: 0,
      totalWithdrawn: 0,
      countPaid: 0,
      countTotal: 0
    }
  });

  const switchTab = useCallback((tab) => {
    setActiveTab(tab);
    setIsAddMenuOpen((v) => v ? false : v);
    setIsAddBillerOpen((v) => v ? false : v);
    setIsRemoveBillerOpen((v) => v ? false : v);
    setIsWithdrawOpen((v) => v ? false : v);
    setIsAddSubOpen((v) => v ? false : v);
    setShowCloseMonthModal((v) => v ? false : v);
  }, []);

  const showAutomaticRollover = Boolean(pendingAutoRollover && pendingAutoRollover !== dismissedRollover);
  const anyModalOpen = isAddMenuOpen || isAddBillerOpen || isRemoveBillerOpen || isWithdrawOpen || isAddSubOpen || showCloseMonthModal || showAutomaticRollover || Boolean(detailSheet || editingField);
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
      localStorage.removeItem(`offline_dashboard_data_${user.id}`);
    }
    localStorage.removeItem('bill_tracker_last_user');
    localStorage.removeItem('offline_dashboard_data');
    await supabase.auth.signOut();
  };

  const fetchDashboardData = useCallback(async (silent = false) => {
    if (!userId) return;
    const requestVersion = ++fetchVersionRef.current;
    const cacheKey = `offline_dashboard_data_${userId}`;
    if (!silent && !hasLoadedDashboardRef.current) setLoading(true);
    try {
      let sData, bData, wData, subData, rbData = [];

      let fetchSuccess = false;
      let hasCachedData = false;

      if (navigator.onLine) {
        try {
          const signal = AbortSignal.timeout(8000);
          const readRows = (table, order) => readAllRows(() => {
            const query = supabase.from(table).select('*').eq('user_id', userId);
            if (order) query.order(order);
            return query.order('id', { ascending: false });
          }, signal);
          const [sRes, bills, withdrawals, subscriptions, templates] = await Promise.all([
            supabase.from('settings').select('*').eq('user_id', userId).maybeSingle().abortSignal(signal),
            readRows('bills'),
            readRows('withdrawals', 'date'),
            readRows('subscriptions', 'renewal_date'),
            readRows('recurring_bills'),
          ]);

          if (sRes.error) throw sRes.error;

          sData = sRes.data;
          bData = bills;
          wData = withdrawals;
          subData = subscriptions;
          rbData = templates;

          fetchSuccess = true;
        } catch (e) {
          console.warn("Live fetch failed or timed out, falling back to cache", e);
        }
      }

      if (!fetchSuccess) {
        const cached = localStorage.getItem(cacheKey);
        hasCachedData = Boolean(cached);
        const cache = JSON.parse(cached || '{}');
        sData = cache.sData || null;
        bData = cache.bData || [];
        wData = cache.wData || [];
        subData = cache.subData || [];
        rbData = cache.rbData || [];
      }

      const currentCalMonth = getCurrentMonthStr();
      const nextCalMonth = getNextMonthStr();
      const prevCalMonth = getBillingMonth(-1);
      const todayDay = new Date().getDate();

      // Detect Rollovers
      const hasRolledOverCurrent = (wData || []).some(w => isRolloverMarker(w, currentCalMonth));
      const hasRolledOverPrev = (wData || []).some(w => isRolloverMarker(w, prevCalMonth));

      let appActiveMonth = currentCalMonth;
      let earlyRolloverMonth = null;
      if (hasRolledOverCurrent) {
        appActiveMonth = nextCalMonth;
        earlyRolloverMonth = currentCalMonth;
      }

      // Generate only missing instances after a successful live read. Stable
      // primary keys make simultaneous fetches/devices safe to retry.
      if ((todayDay >= 15 || hasRolledOverCurrent) && fetchSuccess && (rbData || []).length > 0 && navigator.onLine) {
        try {
          bData = await withTimeout(ensureUpcomingBills(supabase, {
            userId,
            month: nextCalMonth,
            recurringBills: rbData,
            existingBills: bData || [],
          }), 6000);
        } catch (error) {
          console.warn('Could not generate upcoming bills; keeping the existing list.', error);
        }
      }

      if (requestVersion !== fetchVersionRef.current) return;
      if (fetchSuccess) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ sData, bData, wData, subData, rbData }));
        } catch (error) {
          console.warn('Could not cache the dashboard', error);
        }
      }

      const pendingWithdrawals = JSON.parse(localStorage.getItem(`offline_withdrawals_${userId}`) || '[]');
      const pendingBills = JSON.parse(localStorage.getItem(`offline_bill_updates_${userId}`) || '[]');
      const { withdrawals, pendingClosedCentavos } = mergePendingWithdrawals(wData || [], pendingWithdrawals);
      const weeklyBudgetStorageKey = `weekly_budget:${userId}`;
      const weeklyBudget = resolveWeeklyBudget(sData?.weekly_budget, localStorage.getItem(weeklyBudgetStorageKey));
      setSettings({
        income: toCentavos(sData?.monthly_income) / 100,
        savings: (toCentavos(sData?.savings_account_balance) - pendingClosedCentavos) / 100,
        weeklyBudget,
      });
      const hasPendingChanges = pendingWithdrawals.length > 0 || pendingBills.length > 0;
      const fallbackStatus = hasCachedData ? 'Showing data saved on this device.' : 'Connect to load your account data.';
      setDataStatus(hasPendingChanges ? 'Changes saved on this device. Sync pending.' : fetchSuccess ? '' : fallbackStatus);
      const previousMonthHasActivity = (bData || []).some(b => b.month === prevCalMonth)
        || withdrawals.some(w => w.month === prevCalMonth && toCentavos(w.amount) !== 0);
      setPendingAutoRollover(previousMonthHasActivity && !hasRolledOverPrev && !hasRolledOverCurrent ? prevCalMonth : null);

      const pendingByBill = new Map();
      for (const { billId, payload } of pendingBills) {
        pendingByBill.set(billId, { ...pendingByBill.get(billId), ...payload });
      }
      // Also reconcile the raw offline cache. Keep entered amounts/payment
      // history intact and omit only matching untouched duplicate placeholders.
      bData = reconcileBillPlaceholders((bData || []).map(bill => {
        const pending = pendingByBill.get(bill.id);
        if (!pending || bill.status === 'Paid') return bill;
        if (!bill.is_final) return { ...bill, ...pending };
        return pending.status === 'Paid' ? { ...bill, status: 'Paid', paid_date: pending.paid_date } : bill;
      }), [appActiveMonth, nextCalMonth]);

      const currentBills = [];
      const earlyRolloverBills = [];
      const upcomingBills = [];
      const rawHistory = {};
      const rawWithdrawals = {};

      withdrawals.forEach(w => {
        const amt = toCentavos(w.amount);
        if (amt === 0) return; 

        if (!rawWithdrawals[w.month]) rawWithdrawals[w.month] = { total: 0, centavos: 0, logs: [] };
        rawWithdrawals[w.month].logs.push(w);
        rawWithdrawals[w.month].centavos += amt;
        rawWithdrawals[w.month].total = rawWithdrawals[w.month].centavos / 100;
      });

      (bData || []).forEach(b => {
        if (b.month === appActiveMonth) {
          currentBills.push(b);
        } else if (earlyRolloverMonth && b.month === earlyRolloverMonth) {
          earlyRolloverBills.push(b);
        } else if (b.month === nextCalMonth && appActiveMonth !== nextCalMonth && todayDay >= 15) {
          upcomingBills.push(b);
        } else {
          if (!rawHistory[b.month]) rawHistory[b.month] = [];
          rawHistory[b.month].push(b);
        }
      });

      const sortByDueDate = (a, b) => {
        const dA = parseDueDateLogic(a.due_date, a.month);
        const dB = parseDueDateLogic(b.due_date, b.month);
        if (!dA && !dB) return 0; // Preserve the order of the fetched rows.
        if (!dA) return 1;
        if (!dB) return -1;
        return dA.getTime() - dB.getTime();
      };

      currentBills.sort(sortByDueDate);
      earlyRolloverBills.sort(sortByDueDate);
      upcomingBills.sort(sortByDueDate);
      Object.keys(rawHistory).forEach(m => rawHistory[m].sort(sortByDueDate));

      setDashboardData({
        appActiveMonth,
        earlyRolloverMonth,
        earlyRolloverBills,
        upcomingMonth: todayDay >= 15 ? nextCalMonth : null,
        currentBills,
        upcomingBills,
        subscriptions: subData,
        historyMonths: rawHistory,
        recentWithdrawals: rawWithdrawals,
        summary: summarizeMonth(currentBills, rawWithdrawals[appActiveMonth]?.logs || []),
      });

      // Action items due: build urgency map and count
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let dueCount = 0;
      const newUrgencyMap = {};
      let firstDue = null;

      const checkBillDue = (b, monthStr) => {
        if (b.status !== 'Paid') {
          const dueDate = parseDueDateLogic(b.due_date, monthStr);
          if (dueDate) {
            const target = new Date(dueDate);
            target.setHours(0, 0, 0, 0);
            const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            if (diffDays <= 3) {
              newUrgencyMap[b.id] = 'warn3';
              dueCount++;
              if (!firstDue) firstDue = b.id;
            } else if (diffDays <= 7) {
              newUrgencyMap[b.id] = 'warn7';
              dueCount++;
              if (!firstDue) firstDue = b.id;
            }
          }
        }
      };

      currentBills.forEach(b => checkBillDue(b, appActiveMonth));
      if (earlyRolloverMonth) {
        earlyRolloverBills.forEach(b => checkBillDue(b, earlyRolloverMonth));
      }

      (subData || []).forEach(sub => {
        if (sub.status === 'Active' && sub.renewal_date) {
          const renewal = new Date(sub.renewal_date);
          renewal.setHours(0, 0, 0, 0);
          const diffDays = Math.ceil((renewal.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays <= 5) {
            dueCount++;
          }
        }
      });

      setUrgencyMap(newUrgencyMap);
      setActionItemsDue(dueCount);
      setFirstDueBillId(firstDue);

    } catch (error) {
      console.error("Error fetching data:", error);
      if (requestVersion === fetchVersionRef.current) setDataStatus('Could not load current data.');
    } finally {
      if (requestVersion === fetchVersionRef.current) {
        hasLoadedDashboardRef.current = true;
        setLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    const handleOnline = async () => {
      if (!userId || !navigator.onLine || syncingRef.current) return;
      syncingRef.current = true;
      try {
        const withdrawalsKey = `offline_withdrawals_${userId}`;
        const queue = JSON.parse(localStorage.getItem(withdrawalsKey) || localStorage.getItem('offline_withdrawals') || '[]')
          .filter(entry => !entry.user_id || entry.user_id === userId)
          .map(entry => ({
            ...entry,
            id: !entry.id || entry.id.startsWith('w_') ? crypto.randomUUID() : entry.id,
            date: entry.date || new Date().toISOString(),
          }));
        if (queue.length) localStorage.setItem(withdrawalsKey, JSON.stringify(queue));

        const billUpdatesKey = `offline_bill_updates_${userId}`;
        const updatesQueue = JSON.parse(localStorage.getItem(billUpdatesKey) || localStorage.getItem('offline_bill_updates') || '[]')
          .map(update => ({ ...update, mutationId: update.mutationId || crypto.randomUUID() }));
        if (updatesQueue.length) localStorage.setItem(billUpdatesKey, JSON.stringify(updatesQueue));
        if (queue.length) localStorage.removeItem('offline_withdrawals');
        if (updatesQueue.length) localStorage.removeItem('offline_bill_updates');

        for (const entry of queue) {
          if (!active) break;
          const { error } = await writeCashWithdrawal(supabase, entry);
          if (error) {
            console.warn('Withdrawal is still pending sync', error.code);
            continue;
          }
          const remaining = JSON.parse(localStorage.getItem(withdrawalsKey) || '[]').filter(item => item.id !== entry.id);
          localStorage.setItem(withdrawalsKey, JSON.stringify(remaining));
        }

        for (const update of updatesQueue) {
          if (!active) break;
          const { error } = await writeUnpaidBill(supabase, userId, update.billId, update.payload);
          if (error) {
            console.warn('Bill update is still pending sync', error.code);
            break;
          }
          const remaining = JSON.parse(localStorage.getItem(billUpdatesKey) || '[]').filter(item => item.mutationId !== update.mutationId);
          localStorage.setItem(billUpdatesKey, JSON.stringify(remaining));
        }
      } catch (error) {
        console.warn('Background sync failed; preserving the offline queue.', error);
      } finally {
        syncingRef.current = false;
        if (active) fetchDashboardData(true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleOnline);
    const initialLoad = window.setTimeout(() => {
      if (userId) fetchDashboardData();
      if (navigator.onLine && userId) handleOnline();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      invalidateDashboard();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleOnline);
    };
  }, [userId, fetchDashboardData, invalidateDashboard]);

  const queueBillUpdate = (billId, payload) => {
    const queueKey = `offline_bill_updates_${userId}`;
    const queue = JSON.parse(localStorage.getItem(queueKey) || '[]');
    queue.push({ billId, payload, mutationId: crypto.randomUUID() });
    localStorage.setItem(queueKey, JSON.stringify(queue));
    fetchDashboardData(true);
  };

  const handleAmountUpdate = async (billId, newAmount, isFinal = false) => {
    try {
      const payload = { amount: newAmount };
      if (isFinal) {
        payload.is_final = true;
        payload.final_date = new Date().toISOString();
      }

      let success = false;
      if (navigator.onLine) {
        try {
          const { data, error, status } = await writeUnpaidBill(supabase, userId, billId, payload);
          if (!error) {
            success = true;
            if (!data) alert('This bill changed on another device. The list will refresh.');
            fetchDashboardData(true);
          } else if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
            alert('Could not update this bill. Check your session and try again.');
            return;
          }
        } catch {
          console.warn("Live update failed or timed out, falling back to offline queue");
        }
      }

      if (!success) {
        queueBillUpdate(billId, payload);
      }
    } catch (e) {
      console.error("Failed to update amount", e);
      alert('Could not save this bill amount on this device.');
    }
  };

  const handleMarkAsPaid = async (billId) => {
    try {
      const payload = { status: 'Paid', paid_date: new Date().toISOString() };

      let success = false;
      if (navigator.onLine) {
        try {
          const { data, error, status } = await writeUnpaidBill(supabase, userId, billId, payload);
          if (error && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            alert('Could not update this bill. Check your session and try again.');
            return;
          }
          if (error) throw error;
          success = true;
          
          // Check if this was the last unpaid bill
          const unpaidCurrent = dashboardData.currentBills.filter(b => b.status !== 'Paid');
          if (data && unpaidCurrent.length === 1 && unpaidCurrent[0].id === billId) {
            
            const { data: sessionData } = await supabase.auth.getSession();
            const token = sessionData?.session?.access_token;

            if (token) {
              fetch('/api/telegram', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                  message: `🎉 All <b>${dashboardData.appActiveMonth}</b> bills have been paid!\n\nYour total available cash is <b>${formatMoney(netPosition)}</b>.\n\nCheck the app to review!`
                })
              }).catch(console.error);
            }
          }

          fetchDashboardData(true);
        } catch {
          console.warn("Live mark paid failed or timed out, falling back to offline queue");
        }
      }

      if (!success) {
        queueBillUpdate(billId, payload);
      }
    } catch (e) {
      console.error("Failed to mark as paid", e);
      alert('Could not save this payment on this device.');
    }
  };

  const handleIgnoreRenew = async (sub) => {
    try {
      if (!navigator.onLine) {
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
      fetchDashboardData(true);
    } catch (e) {
      console.error("Failed to renew subscription", e);
      alert("Failed to update subscription");
    }
  };

  const handleCancelSub = async (sub) => {
    try {
      if (!navigator.onLine) {
        alert("You must be online to cancel subscriptions.");
        return;
      }
      const { error } = await supabase.from('subscriptions').delete().eq('id', sub.id);
      if (error) throw error;
      fetchDashboardData(true);
    } catch (e) {
      console.error("Failed to cancel subscription", e);
      alert("Failed to cancel subscription");
    }
  };

  const saveSettingsField = async (field, amount) => {
    if (!navigator.onLine) throw new Error('Reconnect to save this amount.');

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
        const cacheKey = `offline_dashboard_data_${userId}`;
        const cache = JSON.parse(localStorage.getItem(cacheKey) || '{}');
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
    const hasQueuedChanges = [`offline_withdrawals_${userId}`, `offline_bill_updates_${userId}`]
      .some(key => JSON.parse(localStorage.getItem(key) || '[]').length > 0);
    if (hasQueuedChanges) {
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
          await fetchDashboardData(true);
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
      await fetchDashboardData(true);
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

  const { netPosition, totalOutflows, remainingThisMonth } = cashPosition(settings, dashboardData.summary);
  const progressPercent = dashboardData.summary.countTotal > 0
    ? (dashboardData.summary.countPaid / dashboardData.summary.countTotal) * 100
    : 0;

  const unpaidActiveCount = dashboardData.summary.countTotal - dashboardData.summary.countPaid;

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
      actionItemsDue={actionItemsDue}
      firstDueBillId={firstDueBillId}
      urgencyMap={urgencyMap}
      scrollToBillId={scrollToBillId}
      setScrollToBillId={setScrollToBillId}
      currentMonthExpanded={currentMonthExpanded}
      setCurrentMonthExpanded={setCurrentMonthExpanded}
      earlyRolloverExpanded={earlyRolloverExpanded}
      setEarlyRolloverExpanded={setEarlyRolloverExpanded}
      expandedPreviousMonth={expandedPreviousMonth}
      setExpandedPreviousMonth={setExpandedPreviousMonth}
      editingField={editingField}
      startEditingField={setEditingField}
      saveSettingsField={saveSettingsField}
      settingsStatus={settingsStatus}
      dataStatus={dataStatus}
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
      closingMonth={closingMonth}
      rolloverError={rolloverError}
      isLastWeekOfMonth={isLastWeekOfMonth}
      getDaysUntilLastWeek={getDaysUntilLastWeek}
      handleAmountUpdate={handleAmountUpdate}
      handleMarkAsPaid={handleMarkAsPaid}
      handleIgnoreRenew={handleIgnoreRenew}
      handleCancelSub={handleCancelSub}
      handleLogout={handleLogout}
      fetchDashboardData={fetchDashboardData}
      getDisplayName={getDisplayName}
      loading={loading}
      netPosition={netPosition}
      totalOutflows={totalOutflows}
      remainingThisMonth={remainingThisMonth}
      progressPercent={progressPercent}
      unpaidActiveCount={unpaidActiveCount}
      remainingMondays={remainingMondays}
    />
  );
}
