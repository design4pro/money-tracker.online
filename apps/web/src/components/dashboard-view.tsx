import { Link } from '@tanstack/react-router';
import { AssetsLiabilitiesWidget } from '~/components/dashboard/assets-liabilities-widget';
import { BalanceTrendWidget } from '~/components/dashboard/balance-trend-widget';
import { BudgetWidget } from '~/components/dashboard/budget-widget';
import { CashFlowWidget } from '~/components/dashboard/cash-flow-widget';
import { CategoriesWatchlistWidget } from '~/components/dashboard/categories-watchlist-widget';
import { CreditUtilizationWidget } from '~/components/dashboard/credit-utilization-widget';
import { DashboardGrid } from '~/components/dashboard/dashboard-grid';
import { ExpensesStructureWidget } from '~/components/dashboard/expenses-structure-widget';
import { FireAssumptionsSheet } from '~/components/dashboard/fire-assumptions';
import { FireWidget } from '~/components/dashboard/fire-widget';
import { GoalsWidget } from '~/components/dashboard/goals-widget';
import { LatestTransactionsWidget } from '~/components/dashboard/latest-transactions-widget';
import { NetWorthWidget } from '~/components/dashboard/net-worth-widget';
import { RecurringWidget } from '~/components/dashboard/recurring-widget';
import { TrackersWidget } from '~/components/dashboard/trackers-widget';
import type { ResolvedLayout } from '~/lib/dashboard-layout';

import type {
  AccountDto,
  BalanceHistoryDto,
  BudgetDto,
  CategoryDto,
  CategoryMonthlyDto,
  GoalDto,
  NetWorthHistoryDto,
  OverviewDto,
  PayeeDto,
  RecurringPaymentDto,
  SpendingByCategoryDto,
  TagDto,
  TrackerDto,
  TransactionDto,
  TransactionGroupDto,
} from '@mt/shared';
import type { FireDto } from '@mt/shared/fire';

/**
 * The dashboard: the chosen month's figures as a grid of widgets. Without an account there are no figures yet, so it
 * shows one message instead of a grid of empty widgets.
 */
export function DashboardView({
  overview,
  categories,
  recent,
  groups,
  accounts,
  tags,
  payees,
  budget,
  comparison,
  watchlist,
  layout,
  goals,
  rules,
  loadedOn,
  months,
  includeCreditLimit = false,
  balanceHistory = null,
  fire = null,
  account,
  trackers = null,
  netWorthToday = null,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  recent: TransactionDto[];
  /** The transaction groups, which Latest transactions shows as one line each. */
  groups: TransactionGroupDto[];
  accounts: AccountDto[];
  tags: TagDto[];
  payees: PayeeDto[];
  /** The chosen month's budget; null when it could not be loaded. */
  budget: BudgetDto | null;
  /** The chosen month's spending per category beside the month before's; null when it could not be loaded. */
  comparison: SpendingByCategoryDto | null;
  /** The watched categories' last months; null when it could not be loaded. */
  watchlist: CategoryMonthlyDto | null;
  /** The widgets in the order they show, and which of them show. */
  layout: ResolvedLayout;
  goals: GoalDto[];
  rules: RecurringPaymentDto[];
  /** The UTC day the data was loaded on, `YYYY-MM-DD`: Recurring's today until the reader's own date is known. */
  loadedOn: string;
  /** How many months the Cash flow chart covers: 12, or 6 when absent. */
  months?: 12;
  /** The credit limits are subtracted from balances: credit utilization reads a balance as the credit left. */
  includeCreditLimit?: boolean;
  /** The month's balance history for Balance trend; null when it could not be loaded. */
  balanceHistory?: BalanceHistoryDto | null;
  /** The FIRE plan as of today; null when it could not be loaded. */
  fire?: FireDto | null;
  /** The one account Balance trend shows; absent for all accounts. */
  account?: string;
  /** Every tracker, for the Trackers widget; null when they could not be loaded. */
  trackers?: TrackerDto[] | null;
  /** Net worth history of today alone, for Assets and liabilities; null when it could not be loaded. */
  netWorthToday?: NetWorthHistoryDto | null;
}) {
  if (accounts.length === 0) {
    return (
      <p>
        <Link to="/accounts" className="text-link underline underline-offset-4">
          Add an account
        </Link>{' '}
        first to see your dashboard.
      </p>
    );
  }
  const currency = overview.currencyCode ?? '';
  return (
    <DashboardGrid layout={layout}>
      {{
        'net-worth': <NetWorthWidget overview={overview} />,
        'latest-transactions': (
          <LatestTransactionsWidget
            recent={recent}
            groups={groups}
            currency={currency}
            accounts={accounts}
            categories={categories}
            tags={tags}
            payees={payees}
          />
        ),
        'cash-flow': <CashFlowWidget overview={overview} months={months} />,
        'expenses-structure': (
          <ExpensesStructureWidget overview={overview} categories={categories} comparison={comparison} />
        ),
        'categories-watchlist': <CategoriesWatchlistWidget monthly={watchlist} categories={categories} />,
        recurring: <RecurringWidget rules={rules} accounts={accounts} loadedOn={loadedOn} currency={currency} />,
        budget: <BudgetWidget budget={budget} month={overview.month} />,
        goals: <GoalsWidget goals={goals} />,
        'credit-utilization': (
          <CreditUtilizationWidget accounts={accounts} currency={currency} includeCreditLimit={includeCreditLimit} />
        ),
        fire: (
          <FireWidget
            fire={fire}
            currency={currency}
            action={fire ? <FireAssumptionsSheet assumptions={fire.assumptions} /> : undefined}
          />
        ),
        'balance-trend': (
          <BalanceTrendWidget
            history={balanceHistory}
            month={overview.month}
            today={loadedOn}
            currency={currency}
            accounts={accounts}
            account={account}
          />
        ),
        trackers: <TrackersWidget trackers={trackers} loadedOn={loadedOn} />,
        'assets-liabilities': <AssetsLiabilitiesWidget history={netWorthToday} />,
      }}
    </DashboardGrid>
  );
}
