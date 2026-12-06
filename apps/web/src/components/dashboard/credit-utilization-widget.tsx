import { AccountAvatar } from '~/components/account-avatar';
import { Meter, type MeterTone } from '~/components/dashboard/meter';
import { ProgressRows } from '~/components/dashboard/progress-rows';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { creditRows, creditTotal, utilizationBand, type UtilizationBand } from '~/lib/credit-utilization';
import { formatPercent } from '~/lib/format';

import type { AccountDto } from '@mt/shared';

const BAND_TONE: Record<UtilizationBand, MeterTone> = { low: 'income', medium: 'warning', high: 'expense' };

/** A figure of the total, as on Cash flow: rows below a 34rem panel, three columns from 34rem. */
const FIGURE = 'flex items-center justify-between gap-3 @min-[34rem]/figures:block';
const FIGURE_VALUE =
  '@container min-w-0 flex-1 text-right text-lg leading-7 font-semibold @min-[34rem]/figures:text-left';

/**
 * Credit utilization: how much of the credit limits is in use now, as a share of all of them (in the base currency)
 * with a bar, the used, limit and available totals, then a row per account with a limit, in its own currency, the
 * most used first. When more is in use than the limit, by the amounts and not the rounded share, the headline and the
 * row say "over limit"; exactly at the limit they show 100% and 0 available, with no word. While amounts are hidden,
 * the share reads "••••" ("share hidden"), and the bars and the "over limit" words go.
 */
export function CreditUtilizationWidget({
  accounts,
  currency,
  includeCreditLimit = false,
}: {
  accounts: AccountDto[];
  currency: string;
  /** Balances are the credit still available, so used is the limit less the balance. */
  includeCreditLimit?: boolean;
}) {
  const hidden = useAmountsHidden();
  const rows = creditRows(accounts, includeCreditLimit);
  const total = creditTotal(rows, includeCreditLimit);

  return (
    <WidgetCard
      id="credit-utilization"
      title="Credit utilization"
      action={<WidgetLink to="/accounts" label="Open accounts" />}
    >
      {rows.length === 0 ? (
        <WidgetEmpty link={{ to: '/accounts', label: 'Set a limit on Accounts' }}>
          No accounts with a credit limit.
        </WidgetEmpty>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="grid gap-2">
            <div>
              <p className="text-sm text-muted-foreground">In use now</p>
              <p className="flex h-9 items-baseline gap-2">
                <span data-slot="share" className="text-3xl leading-9 font-semibold tabular-nums">
                  {hidden ? (
                    <span className="text-subtle">
                      <span aria-hidden="true">••••</span>
                      <span className="sr-only">share hidden</span>
                    </span>
                  ) : total.share === null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">no total</span>
                    </>
                  ) : (
                    formatPercent(total.share)
                  )}
                </span>
                {!hidden && total.over && <span className="text-sm text-danger">over limit</span>}
              </p>
            </div>
            <Meter
              label="Credit limits: share in use"
              share={total.share}
              tone={BAND_TONE[utilizationBand(total.share ?? 0)]}
              percent={false}
              valueText="no total"
            />
          </div>
          <div className="@container/figures">
            <dl className="grid grid-cols-[minmax(0,1fr)] gap-1 @min-[34rem]/figures:grid-cols-3 @min-[34rem]/figures:gap-4">
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Used</dt>
                <dd className={FIGURE_VALUE}>
                  <Money amount={total.used} currency={currency} fit="100cqi" />
                </dd>
              </div>
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Limit</dt>
                <dd className={FIGURE_VALUE}>
                  <Money amount={total.limit} currency={currency} fit="100cqi" />
                </dd>
              </div>
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Available</dt>
                <dd className={FIGURE_VALUE}>
                  <Money amount={total.available} currency={currency} fit="100cqi" />
                </dd>
              </div>
            </dl>
          </div>
          <ProgressRows
            label="Credit accounts"
            nameColumn="Account"
            columns={['Used', 'Limit', 'Available']}
            rows={rows.map((row) => ({
              id: row.account.id,
              name: row.account.name,
              avatar: <AccountAvatar id={row.account.id} name={row.account.name} />,
              meter: {
                label: `${row.account.name}: share of credit limit in use`,
                share: row.share,
                tone: BAND_TONE[row.band],
              },
              currency: row.account.currencyCode,
              amounts: [row.used, row.limit, row.available],
              status: row.over ? 'over limit' : null,
            }))}
          />
        </div>
      )}
    </WidgetCard>
  );
}
