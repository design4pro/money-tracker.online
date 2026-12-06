import { screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FireWidget } from '~/components/dashboard/fire-widget';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { DASHBOARD_WIDGETS } from '~/lib/dashboard-layout';

import { FIRE_DEFAULTS, type FireDto } from '@mt/shared/fire';

import { renderPage } from './render-page';

// jsdom has no layout, so Recharts' ResponsiveContainer would draw nothing.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

const milestones: FireDto['milestones'] = [
  { pct: 25, amount: '250000', hitMonth: 60, date: '2031-12', reached: false },
  { pct: 50, amount: '500000', hitMonth: 110, date: '2036-02', reached: false },
  { pct: 75, amount: '750000', hitMonth: 140, date: '2038-08', reached: false },
  { pct: 100, amount: '1000000', hitMonth: 160, date: '2040-04', reached: false },
];

const ready: FireDto = {
  status: 'ready',
  assumptions: FIRE_DEFAULTS,
  saved: '123456',
  target: '1000000',
  annualSpending: '40000',
  monthlyContribution: '1500.5',
  monthsUsed: 12,
  progressPct: 12.3,
  eta: { months: 160, years: 13, remainingMonths: 4, date: '2040-04', age: null },
  milestones,
  nextMilestone: milestones[0]!,
  reached: null,
  unreachable: null,
  warnings: [],
};

const show = (fire: FireDto | null, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">
        <FireWidget fire={fire} currency="USD" />
      </div>
    </HideAmountsProvider>,
  );
const region = () => screen.getByRole('region', { name: 'FIRE progress' });
const row = (name: RegExp) =>
  within(within(region()).getByRole('table', { name: 'FIRE figures' })).getByRole('row', { name });

describe('the FIRE widget in the layout', () => {
  it('is listed as "FIRE progress" before Balance trend', () => {
    const ids = DASHBOARD_WIDGETS.map((widget) => widget.id);
    expect(DASHBOARD_WIDGETS.find((widget) => widget.id === 'fire')?.title).toBe('FIRE progress');
    expect(ids.indexOf('fire')).toBe(ids.indexOf('balance-trend') - 1);
  });
});

describe('FireWidget', () => {
  it('shows the ring with its percentage and the figures behind it', async () => {
    await show(ready);
    expect(within(region()).getByRole('img', { name: 'FIRE progress: 12.3% of the FIRE number' })).toBeInTheDocument();
    expect(region()).toHaveTextContent('12.3%');

    expect(row(/Saved \(net worth\)/)).toHaveTextContent('USD 123,456.00');
    expect(row(/Regular FIRE number/)).toHaveTextContent('At 4% withdrawal');
    expect(row(/Regular FIRE number/)).toHaveTextContent('USD 1,000,000.00');
    expect(row(/Time to FIRE/)).toHaveTextContent('13 yr 4 mo · Apr 2040');
    expect(row(/Next milestone/)).toHaveTextContent('25% · Dec 2031');
    expect(row(/Annual spending/)).toHaveTextContent('Average of 12 months × 12');
    expect(row(/Annual spending/)).toHaveTextContent('USD 40,000.00');
    expect(row(/Monthly saving/)).toHaveTextContent('Average of 12 months');
    expect(row(/Monthly saving/)).toHaveTextContent('USD 1,500.50');
  });

  it('names the target type and the withdrawal rate in force', async () => {
    await show({ ...ready, assumptions: { ...FIRE_DEFAULTS, targetType: 'lean', withdrawalRatePct: 3.5 } });
    expect(row(/Lean FIRE number/)).toHaveTextContent('At 3.5% withdrawal');
  });

  it('adds the age at FIRE only when there is one', async () => {
    await show({ ...ready, eta: { ...ready.eta!, age: 49 } });
    expect(row(/Time to FIRE/)).toHaveTextContent('13 yr 4 mo · Apr 2040 · at 49');
  });

  it('writes a time under a year without the years', async () => {
    await show({ ...ready, eta: { months: 7, years: 0, remainingMonths: 7, date: '2027-07', age: null } });
    expect(row(/Time to FIRE/)).toHaveTextContent('7 mo · Jul 2027');
  });

  it('hides the ring, the percentage, every amount, the time to FIRE and the milestone while amounts are hidden', async () => {
    await show({ ...ready, eta: { ...ready.eta!, age: 49 } }, true);
    expect(within(region()).getByRole('img', { name: 'FIRE progress hidden' })).toBeInTheDocument();
    expect(region()).not.toHaveTextContent('12.3%');
    expect(region()).not.toHaveTextContent('123,456');
    expect(row(/Saved/)).toHaveTextContent('amount hidden');
    expect(row(/Regular FIRE number/)).toHaveTextContent('amount hidden');
    expect(row(/Time to FIRE/)).toHaveTextContent('hidden');
    expect(row(/Time to FIRE/)).not.toHaveTextContent('2040');
    expect(row(/Next milestone/)).toHaveTextContent('hidden');
    expect(row(/Next milestone/)).not.toHaveTextContent('25%');
  });

  it('shows the same rows in every state while amounts are hidden', async () => {
    const rowNames = () =>
      within(within(region()).getByRole('table', { name: 'FIRE figures' }))
        .getAllByRole('row')
        .map((r) => r.textContent);
    const reached: FireDto = {
      ...ready,
      status: 'reached',
      saved: '1200000',
      progressPct: 120,
      eta: null,
      nextMilestone: null,
      milestones: milestones.map((m) => ({ ...m, hitMonth: 0, date: null, reached: true })),
      reached: { monthlyIncome: '4000' },
    };
    const unreachable: FireDto = {
      ...ready,
      status: 'unreachable',
      eta: null,
      milestones: milestones.map((m) => ({ ...m, hitMonth: null, date: null })),
      nextMilestone: { ...milestones[0]!, hitMonth: null, date: null },
      unreachable: { requiredMonthlyContribution: '833.33' },
    };
    const texts: (string | null)[][] = [];
    for (const fire of [ready, reached, unreachable]) {
      const { unmount } = await show(fire, true);
      texts.push(rowNames());
      unmount();
    }
    expect(texts[0]).toHaveLength(7);
    expect(texts[1]).toEqual(texts[0]);
    expect(texts[2]).toEqual(texts[0]);
  });

  it('says "Regular FIRE reached" with the monthly income the savings support', async () => {
    await show({
      ...ready,
      status: 'reached',
      saved: '1200000',
      progressPct: 120,
      eta: null,
      nextMilestone: null,
      milestones: milestones.map((m) => ({ ...m, hitMonth: 0, date: null, reached: true })),
      reached: { monthlyIncome: '4000' },
    });
    expect(region()).toHaveTextContent('Regular FIRE reached');
    expect(row(/Monthly income/)).toHaveTextContent('USD 4,000.00');
    expect(within(region()).queryByRole('row', { name: /Time to FIRE/ })).not.toBeInTheDocument();
    expect(within(region()).queryByRole('row', { name: /Next milestone/ })).not.toBeInTheDocument();
  });

  it('says the target is out of reach and shows the saving that gets there in 20 years', async () => {
    await show({
      ...ready,
      status: 'unreachable',
      eta: null,
      milestones: milestones.map((m) => ({ ...m, hitMonth: null, date: null })),
      nextMilestone: { ...milestones[0]!, hitMonth: null, date: null },
      unreachable: { requiredMonthlyContribution: '833.33' },
    });
    expect(row(/Time to FIRE/)).toHaveTextContent('Not within 50 years');
    expect(row(/Next milestone/)).toHaveTextContent('25% · not within 50 years');
    expect(row(/Saving needed/)).toHaveTextContent('USD 833.33');
    expect(row(/Saving needed/)).toHaveTextContent('To reach it in 20 years');
  });

  it('explains what it needs when there are fewer than 3 months of income and expenses', async () => {
    await show({
      ...ready,
      status: 'needs-spending',
      monthsUsed: 2,
      target: null,
      annualSpending: null,
      progressPct: null,
      eta: null,
      milestones: [],
      nextMilestone: null,
    });
    expect(region()).toHaveTextContent('FIRE needs 3 months of income and expenses');
    expect(region()).toHaveTextContent('2 of 3 months so far');
    expect(within(region()).queryByRole('img')).not.toBeInTheDocument();
  });

  it('says there is no spending when 3 or more months have no expenses', async () => {
    await show({
      ...ready,
      status: 'needs-spending',
      monthsUsed: 5,
      target: null,
      annualSpending: null,
      progressPct: null,
      eta: null,
      milestones: [],
      nextMilestone: null,
    });
    expect(region()).toHaveTextContent('No expenses were recorded in the last 5 months');
    expect(region()).not.toHaveTextContent('5 of 3 months');
  });

  it('drops the reached status line while amounts are hidden', async () => {
    await show(
      {
        ...ready,
        status: 'reached',
        saved: '1200000',
        progressPct: 120,
        eta: null,
        nextMilestone: null,
        milestones: milestones.map((m) => ({ ...m, hitMonth: 0, date: null, reached: true })),
        reached: { monthlyIncome: '4000' },
      },
      true,
    );
    expect(region()).not.toHaveTextContent('FIRE reached');
  });

  it('shows an empty state with a link to Accounts when there is nothing to measure', async () => {
    await show({ ...ready, status: 'no-data', saved: '0', monthsUsed: 0, target: null, annualSpending: null });
    expect(within(region()).getByRole('link', { name: 'Open Accounts' })).toHaveAttribute('href', '/accounts');
  });

  it('shows an error state when the plan could not be loaded', async () => {
    await show(null);
    expect(region()).toHaveTextContent('The FIRE progress could not be loaded.');
  });

  it('warns when the return does not beat inflation or the savings are negative', async () => {
    await show({ ...ready, warnings: ['return-below-inflation', 'contribution-clamped'] });
    expect(region()).toHaveTextContent('The expected return is not above inflation');
    expect(region()).toHaveTextContent('You spent more than you earned');
  });
});
