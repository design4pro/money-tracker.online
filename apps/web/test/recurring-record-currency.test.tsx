import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringPanel } from '~/components/recurring-panel';

import type { AccountDto, OccurrenceDto, RecurringPaymentDto } from '@mt/shared';

const account = { id: 'a1', name: 'Card', currencyCode: 'PLN' } as AccountDto;

/** A fixed 40 USD bill paid from the PLN account. */
const power: RecurringPaymentDto = {
  id: 'r1',
  name: 'Power',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'bill',
  amount: '40',
  refAmount: '160',
  currencyCode: 'USD',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-02-01',
  autoRecord: false,
  variableAmount: false,
  status: 'active',
  paymentCount: 0,
  occurrenceTotal: null,
};

const converted = { amount: '161.2', currencyCode: 'PLN' };
const due = (day: string, expected: OccurrenceDto['expected']): OccurrenceDto => ({
  day,
  status: 'next',
  payment: null,
  expected,
});

const paid: OccurrenceDto = {
  day: '2026-02-01',
  status: 'paid',
  payment: { transactionId: 't1', accountId: 'a1', time: '2026-02-01T12:00:00Z', amount: '161.2', currencyCode: 'PLN' },
  expected: null,
};
/** What recording the occurrence on 1 Feb answers. */
const recorded = { occurrence: paid, recurringPayment: { ...power, nextDate: '2026-03-01' } };

/**
 * Answers the occurrences of the rule, newest first, honouring `before`, and `answer` for a POST. Returns the requests.
 */
function stubApi(items: OccurrenceDto[], answer: { status?: number; body: unknown } = { body: recorded }) {
  const gets: string[] = [];
  const posts: { path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/recurring/candidates') return Response.json([]);
    if (init?.method !== 'POST') {
      gets.push(path);
      const before = new URL(path, 'http://x').searchParams.get('before');
      return Response.json({ items: items.filter((item) => !before || item.day < before), nextBefore: null });
    }
    posts.push({ path, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return { gets, posts };
}

const renderPanel = (rule: RecurringPaymentDto = power) =>
  render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);

const recordDialog = () => screen.getByRole('dialog', { name: 'Record Power' });
const amountField = () => within(recordDialog()).findByRole('textbox', { name: 'Amount (PLN)' });
const submit = () => userEvent.click(within(recordDialog()).getByRole('button', { name: 'Record payment' }));

const fromRulesTable = () => userEvent.click(screen.getByRole('button', { name: 'Record recurring payment Power' }));

async function openOccurrences() {
  await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Power' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Occurrences' }));
}
const recordOccurrence = async (day: string) =>
  userEvent.click(await screen.findByRole('button', { name: `Record occurrence ${day}` }));

describe.each([
  ['the rules table', fromRulesTable],
  [
    'the Occurrences dialog',
    async () => {
      await openOccurrences();
      await recordOccurrence('1 Feb 2026');
    },
  ],
])('Record from %s on a fixed rule in another currency than its account', (_, open) => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts with the expected amount, says whose rate it is, and records it', async () => {
    const { posts } = stubApi([due('2026-02-01', converted)]);
    renderPanel();
    await open();

    const field = await amountField();
    expect(field).toHaveValue('161.20');
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription('Converted at the rate of 1 Feb 2026.');
    expect(posts).toEqual([]);

    await submit();

    await waitFor(() =>
      expect(posts).toEqual([{ path: '/api/recurring/r1/occurrences/2026-02-01/record', body: { amount: '161.20' } }]),
    );
  });

  it('starts empty and says no rate is stored for the day, so the amount can be typed', async () => {
    const { posts } = stubApi([due('2026-02-01', null)]);
    renderPanel();
    await open();

    const field = await amountField();
    expect(field).toHaveValue('');
    expect(field).toHaveAccessibleDescription('No exchange rate is stored for 1 Feb 2026. Enter the amount.');
    await userEvent.type(field, '170');
    await submit();

    await waitFor(() => expect(posts.map((post) => post.body)).toEqual([{ amount: '170' }]));
  });

  it('shows the API’s refusal in the dialog', async () => {
    const message = 'amount has more decimal places than PLN allows (2)';
    stubApi([due('2026-02-01', converted)], { status: 422, body: { error: 'ValidationError', message } });
    renderPanel();
    await open();
    await amountField();
    await submit();

    expect(await within(recordDialog()).findByRole('alert')).toHaveTextContent(message);
  });
});

describe('the record dialog of a rule in another currency', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for the amount by hand when the expected one cannot be loaded', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ message: 'boom' }, { status: 500 }));
    renderPanel();
    await fromRulesTable();

    const field = await amountField();
    expect(field).toHaveValue('');
    expect(field).toHaveAccessibleDescription('The converted amount could not be loaded. Enter the amount.');
  });

  it('asks for the amount of the occurrence that is next after one was recorded', async () => {
    const items = [due('2026-02-01', converted)];
    stubApi(items);
    renderPanel();
    await openOccurrences();
    await recordOccurrence('1 Feb 2026');
    await amountField();
    items.unshift(due('2026-03-01', { amount: '158.4', currencyCode: 'PLN' }));
    await submit();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Record Power' })).not.toBeInTheDocument());

    await recordOccurrence('1 Mar 2026');

    expect(await amountField()).toHaveValue('158.40');
  });

  it('starts empty when the expected amount is not in the account’s currency', async () => {
    stubApi([due('2026-02-01', { amount: '40', currencyCode: 'USD' })]);
    renderPanel();
    await fromRulesTable();

    const field = await amountField();
    expect(field).toHaveValue('');
    expect(field).toHaveAccessibleDescription('The converted amount could not be loaded. Enter the amount.');
  });

  it('does not blame a missing rate when the occurrence has been paid meanwhile', async () => {
    stubApi([paid]);
    renderPanel();
    await fromRulesTable();

    const field = await amountField();
    expect(field).toHaveValue('');
    expect(field).not.toHaveAccessibleDescription();
  });

  it('is not opened for a fixed rule in its account’s currency, which records in one click', async () => {
    const { posts } = stubApi([]);
    renderPanel({ ...power, currencyCode: 'PLN' });
    await fromRulesTable();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(posts).toEqual([{ path: '/api/recurring/r1/record', body: undefined }]));
  });
});
