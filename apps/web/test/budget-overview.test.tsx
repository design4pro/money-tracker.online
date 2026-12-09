import { fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BudgetOverview, paceDayLine } from '~/components/budget-overview';
import { HideAmountsProvider } from '~/components/hide-amounts';

import type { BudgetDto, BudgetPaceDto } from '@mt/shared';

import { renderPage } from './render-page';

const pace = (over: Partial<BudgetPaceDto> = {}): BudgetPaceDto => ({
  day: 12,
  days: 31,
  daysLeft: 19,
  spentPercent: 31,
  expectedPercent: 42,
  basis: 'history',
  state: 'ok',
  ...over,
});

const budget = (over: Partial<BudgetDto> = {}): BudgetDto => ({
  month: '2026-12',
  currencyCode: 'USD',
  lines: [],
  groups: [],
  note: null,
  pace: pace(),
  unbudgeted: '0',
  totals: { carriedIn: '80', assigned: '1000', spent: '310.1', remaining: '769.9' },
  ...over,
});

const page = (ui: ReactNode, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">{ui}</div>
    </HideAmountsProvider>,
  );

/** The breakdown's rows as "sign label amount", the sign blank on the first row. */
function breakdown(): string[] {
  const list = screen.getByRole('region', { name: 'Breakdown' }).querySelector('dl')!;
  return [...list.children].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
}

describe('BudgetOverview', () => {
  it('adds up the month: Carried in + Assigned − Spent = Left, with the result in body weight', async () => {
    await page(<BudgetOverview budget={budget()} onChanged={() => {}} />);
    expect(breakdown()).toEqual([
      'Carried in USD 80.00',
      '+ Assigned USD 1,000.00',
      '− Spent USD 310.10',
      '= Left USD 769.90',
    ]);
    const left = screen.getByText('Left').closest('div')!;
    expect(left.className).toContain('font-medium');
  });

  it('shows an overspent month with a minus and the danger colour on Left', async () => {
    await page(
      <BudgetOverview
        budget={budget({ totals: { carriedIn: '-40', assigned: '100', spent: '70', remaining: '-10' } })}
        onChanged={() => {}}
      />,
    );
    expect(breakdown()).toEqual([
      'Carried in −USD 40.00',
      '+ Assigned USD 100.00',
      '− Spent USD 70.00',
      '= Left −USD 10.00',
    ]);
    const left = within(screen.getByText('Left').closest('div')!).getByText('−USD 10.00');
    expect(left.className).toContain('text-destructive');
  });

  it('masks the breakdown and the pace while amounts are hidden, and keeps the note', async () => {
    await page(<BudgetOverview budget={budget({ note: 'Car insurance due' })} onChanged={() => {}} />, true);
    expect(breakdown()).toEqual([
      'Carried in ••••amount hidden',
      '+ Assigned ••••amount hidden',
      '− Spent ••••amount hidden',
      '= Left ••••amount hidden',
    ]);
    const pace = screen.getByRole('region', { name: 'Spending pace' });
    for (const bar of within(pace).getAllByRole('progressbar')) {
      expect(bar).not.toHaveAttribute('aria-valuenow');
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
    expect(pace).not.toHaveTextContent('%');
    expect(pace).toHaveTextContent('Pace hidden');
    expect(pace).not.toHaveTextContent('on pace');
    // The day line gives no amount away.
    expect(pace).toHaveTextContent('Day 12 of 31 · 19 days left');
    expect(screen.getByRole('textbox', { name: 'Note for December 2026' })).toHaveValue('Car insurance due');
  });

  it('shows the spent and expected shares as bars with their percents, labelled by the basis', async () => {
    await page(<BudgetOverview budget={budget()} onChanged={() => {}} />);
    expect(screen.getByRole('progressbar', { name: 'Spent' })).toHaveAttribute('aria-valuetext', '31%');
    expect(screen.getByRole('progressbar', { name: 'Usually by today' })).toHaveAttribute('aria-valuetext', '42%');
  });

  it('labels the expected bar "Time elapsed" without history, and caps a share over 100 on the bar', async () => {
    await page(
      <BudgetOverview
        budget={budget({ pace: pace({ basis: 'elapsed', spentPercent: 112.5, state: 'over' }) })}
        onChanged={() => {}}
      />,
    );
    const spent = screen.getByRole('progressbar', { name: 'Spent' });
    expect(spent).toHaveAttribute('aria-valuenow', '100');
    expect(spent).toHaveAttribute('aria-valuetext', '112.5%');
    expect(screen.getByRole('progressbar', { name: 'Time elapsed' })).toBeInTheDocument();
  });

  it.each([
    [pace({ state: 'ok' }), 'Spending on pace', 'text-muted-foreground'],
    [pace({ state: 'ahead', spentPercent: 60 }), 'Spending ahead of the usual pace', 'text-warning'],
    [pace({ state: 'ahead', basis: 'elapsed', spentPercent: 60 }), 'Spending ahead of time elapsed', 'text-warning'],
    [pace({ state: 'over', spentPercent: 120 }), 'Overspent', 'text-danger'],
    [pace({ state: null, spentPercent: null, expectedPercent: null }), 'Nothing assigned yet', 'text-muted-foreground'],
  ])('says the state in words: %#', async (value, words, tone) => {
    await page(<BudgetOverview budget={budget({ pace: value })} onChanged={() => {}} />);
    const state = screen.getByText(words);
    expect(state.className).toContain(tone);
  });

  it('shows "—" and names why for a share there is none of', async () => {
    await page(
      <BudgetOverview
        budget={budget({ pace: pace({ state: null, spentPercent: null, expectedPercent: null }) })}
        onChanged={() => {}}
      />,
    );
    const spent = screen.getByRole('progressbar', { name: 'Spent' });
    expect(spent).toHaveAttribute('aria-valuetext', 'nothing assigned');
    expect(spent.parentElement).toHaveTextContent('—');
  });

  it('counts the note as it is typed and saves it for the month', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ month: '2026-12', note: 'Gifts' })));
    vi.stubGlobal('fetch', send);
    const onChanged = vi.fn();
    await page(<BudgetOverview budget={budget()} onChanged={onChanged} />);
    const note = screen.getByRole('textbox', { name: 'Note for December 2026' });
    expect(note).toHaveAttribute('maxlength', '1000');
    expect(screen.getByText('0/1,000')).toBeInTheDocument();
    fireEvent.change(note, { target: { value: 'Gifts' } });
    expect(screen.getByText('5/1,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Note saved.')).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith(
      '/api/budget/notes/2026-12',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ note: 'Gifts' }) }),
    );
    expect(onChanged).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('paceDayLine', () => {
  it.each([
    [pace(), 'Day 12 of 31 · 19 days left'],
    [pace({ day: 29, days: 30, daysLeft: 1 }), 'Day 29 of 30 · 1 day left'],
    [pace({ day: 30, days: 30, daysLeft: 0 }), 'Day 30 of 30 · no days left'],
    [pace({ day: 0, days: 28, daysLeft: 28 }), 'Not started · 28 days'],
  ])('%#', (value, words) => {
    expect(paceDayLine(value)).toBe(words);
  });
});
