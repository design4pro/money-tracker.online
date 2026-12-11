import { createFileRoute, Link } from '@tanstack/react-router';
import { DashboardView } from '~/components/dashboard-view';
import { DashboardCustomize } from '~/components/dashboard/dashboard-customize';
import { LATEST_COUNT } from '~/components/dashboard/latest-transactions-widget';
import { MonthNav } from '~/components/month-nav';
import { PageDataError } from '~/components/route-status';
import { monthRange } from '~/lib/balance-trend';
import { resolveLayout } from '~/lib/dashboard-layout';
import { latestTransactions } from '~/lib/latest-transactions';
import {
  getBalanceHistoryFn,
  getBudgetFn,
  getCategoryMonthlyFn,
  getFireFn,
  getNetWorthHistoryFn,
  getOverviewFn,
  getPreferencesFn,
  getSpendingByCategoryFn,
  listAccountsFn,
  listCategoriesFn,
  listGoalsFn,
  listPayeesFn,
  listRecurringFn,
  listTagsFn,
  listTransactionGroupsFn,
  listTrackersFn,
  getSettingsFn,
  listTransactionsFn,
} from '~/server/api';

import { MONTH_PATTERN } from '@mt/shared';

/**
 * `month` picks the month shown, the server's current month when absent. `months` is how many months the Cash flow
 * chart covers: 12, or 6 when absent. `account` is the one account Balance trend shows, all accounts when absent.
 */
export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: (search: Record<string, unknown>): { month?: string; months?: 12; account?: string } => ({
    month: typeof search.month === 'string' && MONTH_PATTERN.test(search.month) ? search.month : undefined,
    months: search.months === 12 || search.months === '12' ? 12 : undefined,
    account: typeof search.account === 'string' && search.account !== '' ? search.account : undefined,
  }),
  loaderDeps: ({ search }) => ({ month: search.month, months: search.months, account: search.account }),
  loader: async ({ deps }) => {
    // Started first so it runs beside the other requests; a failed call leaves Balance trend with its error state.
    const balanceHistory = getBalanceHistoryFn({
      data: { ...monthRange(deps.month ?? new Date().toISOString().slice(0, 7)), accountId: deps.account },
    }).catch(() => null);
    // The FIRE figures are as of today whatever month shows; a failed call leaves its widget with an error state.
    const fire = getFireFn().catch(() => null);
    // A failed call leaves the Trackers widget with its error state.
    const trackers = listTrackersFn().catch(() => null);
    // Assets and liabilities are today's whatever month shows: a range of today alone has that one point.
    const today = new Date().toISOString().slice(0, 10);
    const netWorthToday = getNetWorthHistoryFn({ data: { from: today, to: today, granularity: 'week' } }).catch(
      () => null,
    );
    const [
      overview,
      categories,
      page,
      accounts,
      tags,
      payees,
      budget,
      goals,
      rules,
      includeCreditLimit,
      comparison,
      watchlist,
      preferences,
      groups,
    ] = await Promise.all([
      getOverviewFn({ data: { month: deps.month, months: deps.months ?? 6 } }),
      listCategoriesFn(),
      listTransactionsFn({ data: {} }),
      listAccountsFn(),
      listTagsFn(),
      listPayeesFn(),
      getBudgetFn({ data: { month: deps.month } }),
      listGoalsFn(),
      listRecurringFn(),
      // Without it the widget reads balances as they are.
      getSettingsFn().then(
        (settings) => settings.includeCreditLimitInStats,
        () => false,
      ),
      getSpendingByCategoryFn({ data: { month: deps.month } }),
      // The server follows the user's watched categories (preference `watchedCategoryIds`), or picks the top
      // categories of the last 6 months when there are none.
      getCategoryMonthlyFn({ data: { month: deps.month, months: 6 } }),
      // The dashboard layout; a failed call shows the default one.
      getPreferencesFn(),
      // Without them Latest transactions lists every member of a group on its own.
      listTransactionGroupsFn().then(
        (found) => found ?? [],
        () => [],
      ),
    ]);
    const recent = await latestTransactions(
      page,
      (cursor) => listTransactionsFn({ data: { cursor } }),
      groups,
      LATEST_COUNT,
    );
    // The server's UTC date at load. Before hydration it places Recurring's 30 days and, through `overdueBefore`,
    // decides the overdue badges for dates before the day before it. It must stay the UTC date at load time: the
    // guarantee that those badges hold in every time zone depends on it.
    const loadedOn = new Date().toISOString().slice(0, 10);
    return {
      overview,
      categories,
      recent,
      groups,
      accounts,
      tags,
      payees,
      budget,
      goals,
      rules,
      loadedOn,
      includeCreditLimit,
      comparison,
      watchlist,
      preferences,
      balanceHistory: await balanceHistory,
      fire: await fire,
      trackers: await trackers,
      netWorthToday: await netWorthToday,
    };
  },
  head: () => ({ meta: [{ title: 'Dashboard - money-tracker.online' }] }),
  component: DashboardPage,
});

function DashboardPage() {
  const {
    overview,
    categories,
    recent,
    groups,
    accounts,
    tags,
    payees,
    budget,
    goals,
    rules,
    loadedOn,
    includeCreditLimit,
    comparison,
    watchlist,
    preferences,
    balanceHistory,
    fire,
    trackers,
    netWorthToday,
  } = Route.useLoaderData();
  const { months, account } = Route.useSearch();
  const layout = resolveLayout(preferences.dashboardLayout);

  if (!overview) return <PageDataError what="The dashboard" />;
  if (!overview.currencyCode) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-semibold">Dashboard</h1>
        <p>
          Choose a base currency in{' '}
          <Link to="/settings" className="text-link underline underline-offset-4">
            Settings
          </Link>{' '}
          first. The figures are shown in it.
        </p>
      </>
    );
  }
  return (
    <>
      {/*
        Below 640px the month switcher has a line of its own under the title and Customize shares the title's line, so
        the title's web font, which comes in after the first paint and is wider than the fallback, never pushes the
        switcher onto the next line (no layout shift). From 640px the switcher and then Customize follow the title.
      */}
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl">Dashboard</h1>
        <div className="max-sm:order-last max-sm:basis-full sm:ml-auto">
          <MonthNav to="/dashboard" month={overview.month} />
        </div>
        {accounts.length > 0 && (
          <DashboardCustomize
            layout={layout}
            stored={preferences.dashboardLayout !== null}
            className="max-sm:ml-auto"
          />
        )}
      </div>
      <DashboardView
        overview={overview}
        categories={categories}
        recent={recent}
        groups={groups}
        accounts={accounts}
        tags={tags}
        payees={payees}
        budget={budget}
        comparison={comparison}
        watchlist={watchlist}
        layout={layout}
        goals={goals}
        rules={rules}
        loadedOn={loadedOn}
        months={months}
        includeCreditLimit={includeCreditLimit}
        balanceHistory={balanceHistory}
        fire={fire}
        account={account}
        trackers={trackers}
        netWorthToday={netWorthToday}
      />
    </>
  );
}
