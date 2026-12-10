import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringPanel } from '~/components/recurring-panel';

import type { AccountDto, CategoryDto, RecurringCandidateDto, RecurringPaymentDto } from '@mt/shared';

const account: AccountDto = {
  id: 'a1',
  name: 'Wallet',
  category: 'general',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '100',
  refCurrentBalance: '100',
  creditLimit: '0',
  refCreditLimit: '0',
  excludeFromStats: false,
};

const savings: AccountDto = { ...account, id: 'a2', name: 'Savings' };

const food: CategoryDto = {
  id: 'c1',
  name: 'Streaming',
  color: '#000000',
  parentId: null,
  type: 'custom',
  archived: false,
};

const candidate = (over: Partial<RecurringCandidateDto> = {}): RecurringCandidateDto => ({
  signature: 'netflix|a2|USD|expense',
  name: 'Netflix',
  type: 'expense',
  accountId: 'a2',
  currencyCode: 'USD',
  amount: '15.99',
  unit: 'week',
  interval: 2,
  startDate: '2026-12-15',
  categoryId: 'c1',
  occurrenceCount: 6,
  lastDate: '2026-12-01',
  confidence: 'high',
  transactionIds: [],
  ...over,
});

const gym = candidate({ signature: 'gym|a1|USD|expense', name: 'Gym', accountId: 'a1', confidence: 'medium' });

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Answers `GET /api/recurring/candidates` from `lists` in turn (the last one repeats), and writes from `write`. */
function stubApi(lists: (Response | Promise<Response>)[], write: () => Response = () => json(undefined, 204)) {
  let reads = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/recurring/candidates' && !init?.method) {
      return (await lists[Math.min(reads++, lists.length - 1)]!).clone();
    }
    return write();
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** The panel as the page renders it: reloading hands it a new list of rules. */
function Page() {
  const [rules, setRules] = useState<RecurringPaymentDto[]>([]);
  return (
    <RecurringPanel rules={rules} accounts={[account, savings]} categories={[food]} onChanged={() => setRules([])} />
  );
}

const TITLE = 'Suggested recurring payments';
const section = () => screen.queryByRole('region', { name: TITLE });
const table = () => screen.findByRole('table', { name: TITLE });

afterEach(() => vi.unstubAllGlobals());

describe('suggested recurring payments', () => {
  it('shows a skeleton while they load', () => {
    stubApi([new Promise<Response>(() => {})]);
    render(<Page />);
    expect(within(section()!).getByRole('status')).toHaveTextContent('Loading suggested recurring payments');
  });

  it('is hidden when there are none', async () => {
    stubApi([json([])]);
    render(<Page />);
    await waitFor(() => expect(section()).not.toBeInTheDocument());
  });

  it('says that they could not be loaded and loads them again on Try again', async () => {
    stubApi([json({ message: 'Suggestions are unavailable' }, 500), json([candidate()])]);
    render(<Page />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Suggestions are unavailable');

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await table()).toHaveTextContent('Netflix');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lists each with its account, amount, cadence, count, last date and confidence', async () => {
    stubApi([json([candidate(), gym])]);
    render(<Page />);
    const [, netflix, second] = within(await table()).getAllByRole('row');
    for (const text of [
      'Netflix',
      'Savings',
      '15.99',
      'Every 2 weeks',
      'Seen 6 times',
      '1 Dec 2026',
      'High confidence',
    ])
      expect(netflix).toHaveTextContent(text);
    expect(second).toHaveTextContent('Medium confidence');
  });

  const add = (name: string) => screen.findByRole('button', { name: `Add suggestion ${name}` });
  const dismiss = (name: string) => screen.findByRole('button', { name: `Dismiss suggestion ${name}` });
  const sent = (fetch: ReturnType<typeof stubApi>, url: string) =>
    JSON.parse(String(fetch.mock.calls.find(([to, init]) => to === url && init?.method === 'POST')![1]!.body));

  it('fills the form from the suggestion on Add and moves focus to it', async () => {
    stubApi([json([candidate()])]);
    render(<Page />);

    await userEvent.click(await add('Netflix'));

    expect(screen.getByLabelText('Payment name')).toHaveValue('Netflix');
    expect(screen.getByLabelText('Payment name')).toHaveFocus();
    expect(screen.getByLabelText('Payment amount')).toHaveValue('15.99');
    expect(screen.getByLabelText('Pay from account')).toHaveValue('a2');
    expect(screen.getByLabelText('Payment type')).toHaveValue('expense');
    expect(screen.getByLabelText('Kind')).toHaveValue('subscription');
    expect(screen.getByLabelText('Repeat every')).toHaveValue(2);
    expect(screen.getByLabelText('Repeat unit')).toHaveValue('week');
    expect(screen.getByLabelText('First payment date')).toHaveValue('2026-12-15');
    expect(screen.getByLabelText('Payment category')).toHaveValue('c1');
  });

  it('saves with the suggestion’s signature, then drops the row once the rules have reloaded', async () => {
    const fetch = stubApi([json([candidate(), gym]), json([gym])], () => json({}, 201));
    render(<Page />);
    await userEvent.click(await add('Netflix'));

    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));

    expect(sent(fetch, '/api/recurring')).toMatchObject({
      candidateSignature: 'netflix|a2|USD|expense',
      name: 'Netflix',
      kind: 'subscription',
      amount: '15.99',
      currencyCode: 'USD',
      accountId: 'a2',
      categoryId: 'c1',
      type: 'expense',
      unit: 'week',
      interval: 2,
      startDate: '2026-12-15',
    });
    await waitFor(async () => expect(await table()).not.toHaveTextContent('Netflix'));
    expect(screen.getByLabelText('Payment name')).toHaveValue('');
  });

  it('keeps the suggestion’s currency when its account has another one', async () => {
    const fetch = stubApi([json([candidate()])], () => json({}, 201));
    const zloty = { ...savings, currencyCode: 'PLN' };
    render(<RecurringPanel rules={[]} accounts={[account, zloty]} categories={[food]} onChanged={vi.fn()} />);

    await userEvent.click(await add('Netflix'));

    expect(screen.getByLabelText('Pay from account')).toHaveValue('a2');
    expect(screen.getByLabelText('Currency')).toHaveValue('USD');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(sent(fetch, '/api/recurring')).toMatchObject({ accountId: 'a2', currencyCode: 'USD' });
  });

  it('empties the form on Cancel, and what is added next carries no signature', async () => {
    const fetch = stubApi([json([candidate()])], () => json({}, 201));
    render(<Page />);
    await userEvent.click(await add('Netflix'));

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Payment name')).toHaveValue('');
    await userEvent.type(screen.getByLabelText('Payment name'), 'Rent');
    await userEvent.type(screen.getByLabelText('Payment amount'), '800');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));

    expect(sent(fetch, '/api/recurring')).not.toHaveProperty('candidateSignature');
  });

  it('removes a dismissed suggestion once the API has answered, and moves focus to the next one', async () => {
    let answer!: (response: Response) => void;
    const fetch = stubApi([json([candidate(), gym])], () => new Promise<Response>((r) => (answer = r)) as never);
    render(<Page />);

    await userEvent.click(await dismiss('Netflix'));

    expect(sent(fetch, '/api/recurring/candidates/dismiss')).toEqual({ signature: 'netflix|a2|USD|expense' });
    expect(await table()).toHaveTextContent('Netflix');
    answer(json(undefined, 204));
    await waitFor(async () => expect(await table()).not.toHaveTextContent('Netflix'));
    expect(await dismiss('Gym')).toHaveFocus();
  });

  it('is hidden once the last suggestion is dismissed', async () => {
    stubApi([json([candidate()])]);
    render(<Page />);

    await userEvent.click(await dismiss('Netflix'));

    await waitFor(() => expect(section()).not.toBeInTheDocument());
  });

  it('keeps the row and says why when it cannot be dismissed', async () => {
    stubApi([json([candidate()])], () => json({ message: 'The suggestion could not be dismissed' }, 500));
    render(<Page />);

    await userEvent.click(await dismiss('Netflix'));

    expect(await screen.findByRole('alert')).toHaveTextContent('The suggestion could not be dismissed');
    expect(await table()).toHaveTextContent('Netflix');
  });

  it('reaches each row’s actions with Tab and runs them with Enter', async () => {
    stubApi([json([candidate()])]);
    render(<Page />);
    const addButton = await add('Netflix');

    addButton.focus();
    await userEvent.tab();
    expect(await dismiss('Netflix')).toHaveFocus();
    await userEvent.tab({ shift: true });
    await userEvent.keyboard('{Enter}');

    expect(screen.getByLabelText('Payment name')).toHaveValue('Netflix');
  });

  it('moves focus to the page once the last suggestion is dismissed', async () => {
    stubApi([json([candidate()])]);
    render(
      <main id="main" tabIndex={-1}>
        <Page />
      </main>,
    );

    await userEvent.click(await dismiss('Netflix'));

    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  });

  it('empties the form when the suggestion it holds is dismissed', async () => {
    stubApi([json([candidate(), gym])]);
    render(<Page />);
    await userEvent.click(await add('Netflix'));

    await userEvent.click(await dismiss('Netflix'));

    await waitFor(() => expect(screen.getByLabelText('Payment name')).toHaveValue(''));
  });

  it('drops the error of a failed dismissal when the list is loaded again', async () => {
    stubApi([json([candidate()])], () => json({ message: 'boom' }, 500));
    const { rerender } = render(
      <RecurringPanel rules={[]} accounts={[account, savings]} categories={[]} onChanged={vi.fn()} />,
    );
    await userEvent.click(await dismiss('Netflix'));
    await screen.findByText('boom');

    rerender(<RecurringPanel rules={[]} accounts={[account, savings]} categories={[]} onChanged={vi.fn()} />);

    await waitFor(() => expect(screen.queryByText('boom')).not.toBeInTheDocument());
  });
});
