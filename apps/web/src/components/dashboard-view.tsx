import { Link } from '@tanstack/react-router';
import { CashFlowWidget } from '~/components/dashboard/cash-flow-widget';
import { DashboardGrid } from '~/components/dashboard/dashboard-grid';
import { ExpensesStructureWidget } from '~/components/dashboard/expenses-structure-widget';
import { LatestTransactionsWidget } from '~/components/dashboard/latest-transactions-widget';
import { NetWorthWidget } from '~/components/dashboard/net-worth-widget';

import type { AccountDto, CategoryDto, OverviewDto, PayeeDto, TagDto, TransactionDto } from '@mt/shared';

/**
 * The dashboard: the chosen month's figures as a grid of widgets. Without an account there are no figures yet, so it
 * shows one message instead of four empty widgets.
 */
export function DashboardView({
  overview,
  categories,
  recent,
  accounts,
  tags,
  payees,
  months,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  recent: TransactionDto[];
  accounts: AccountDto[];
  tags: TagDto[];
  payees: PayeeDto[];
  /** How many months the Cash flow chart covers: 12, or 6 when absent. */
  months?: 12;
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
  return (
    <DashboardGrid>
      {{
        'net-worth': <NetWorthWidget overview={overview} />,
        'latest-transactions': (
          <LatestTransactionsWidget
            recent={recent}
            accounts={accounts}
            categories={categories}
            tags={tags}
            payees={payees}
          />
        ),
        'cash-flow': <CashFlowWidget overview={overview} months={months} />,
        'expenses-structure': <ExpensesStructureWidget overview={overview} categories={categories} />,
      }}
    </DashboardGrid>
  );
}
