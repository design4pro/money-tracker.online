import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AccountDto,
  BudgetDto,
  CategoryDto,
  GoalDto,
  OverviewDto,
  RecurringPaymentDto,
  TransactionDto,
} from '@mt/shared';

const { signIn, signUp, social, requestPasswordReset, resetPassword } = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  social: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
}));
vi.mock('~/lib/auth-client', () => ({
  authClient: { signIn: { email: signIn, social }, signUp: { email: signUp }, requestPasswordReset, resetPassword },
}));
// The server function module imports `cloudflare:workers`, which only exists in a Worker.
vi.mock('~/server/api', () => ({ listTransactionsFn: vi.fn() }));

import { AccountsTable } from '~/components/accounts-table';
import { DashboardView } from '~/components/dashboard-view';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { LoginForm, verificationOutcome } from '~/components/login-form';
import { Money } from '~/components/money';
import { ForgotPasswordForm, ResetPasswordForm } from '~/components/password-reset-forms';
import { ConfirmDialog } from '~/components/row-actions';
import { TransactionsTable } from '~/components/transactions-table';
import { Badge } from '~/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { resolveLayout } from '~/lib/dashboard-layout';

import { verificationURL } from '@mt/shared/app-paths';
import { FIRE_DEFAULTS, type FireDto } from '@mt/shared/fire';

import { renderPage } from './render-page';

const account: AccountDto = {
  id: 'a1',
  name: 'Checking',
  category: 'general',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '100.5',
  refCurrentBalance: '100.5',
  creditLimit: '0',
  refCreditLimit: '0',
  excludeFromStats: false,
};
const tx = (over: Partial<TransactionDto>): TransactionDto => ({
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  currencyCode: 'USD',
  amount: '12.5',
  refAmount: '12.5',
  type: 'expense',
  time: '2026-01-02T00:00:00.000Z',
  note: 'Coffee',
  isPlanned: false,
  excludeFromStats: false,
  transferId: null,
  originalAmount: null,
  originalCurrencyCode: null,
  transferCurrencyCode: null,
  tagIds: [],
  splits: [],
  groupId: null,
  refund: null,
  payeeId: null,
  recurringId: null,
  occurrenceDate: null,
  ...over,
});

describe('LoginForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('signs in and calls onSuccess', async () => {
    signIn.mockResolvedValue({ error: null });
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'password123',
      callbackURL: '/login?verified=1&redirect=%2Faccounts',
    });
    expect(onSuccess).toHaveBeenCalled();
  });

  it('announces an error and does not call onSuccess', async () => {
    signIn.mockResolvedValue({ error: { message: 'Invalid email or password' } });
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('opens in sign-up mode when asked to', () => {
    render(<LoginForm onSuccess={vi.fn()} initialMode="sign-up" />);
    expect(screen.getByLabelText('Name')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeVisible();
  });

  it('switches to sign-up and sends the name', async () => {
    signUp.mockResolvedValue({ error: null });
    render(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /create one/i }));
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(signUp).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'password123',
      name: 'Ada',
      callbackURL: '/login?verified=1&redirect=%2Faccounts',
    });
  });
});

describe('email verification outcome', () => {
  it('sends the verification link to the login page, keeping the target', () => {
    expect(verificationURL('/transactions?month=2026-12')).toBe(
      '/login?verified=1&redirect=%2Ftransactions%3Fmonth%3D2026-12',
    );
  });

  it('confirms a verified address and explains a rejected link', () => {
    expect(verificationOutcome(undefined, undefined)).toEqual({ notice: null, error: null });
    expect(verificationOutcome(true, undefined).notice).toBe('Your email address is verified. Sign in to continue.');
    expect(verificationOutcome(true, 'TOKEN_EXPIRED').error).toMatch(/expired/);
    expect(verificationOutcome(true, 'INVALID_TOKEN').error).toMatch(/not valid/);
  });

  it('shows the outcome on the form', () => {
    render(<LoginForm onSuccess={vi.fn()} initialNotice="Verified." initialError={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Verified.');
    render(<LoginForm onSuccess={vi.fn()} initialError="Link expired." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Link expired.');
  });
});

describe('LoginForm optional sign-in methods', () => {
  beforeEach(() => vi.clearAllMocks());
  const features = { emailVerification: false, google: false, github: false };

  it('offers only the configured providers and starts the OAuth flow', async () => {
    social.mockResolvedValue({ error: null });
    render(<LoginForm onSuccess={vi.fn()} features={{ ...features, github: true }} />);
    expect(screen.queryByRole('button', { name: /Google/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    expect(social).toHaveBeenCalledWith({ provider: 'github', callbackURL: '/accounts' });
  });

  it('shows nothing extra without configuration', () => {
    render(<LoginForm onSuccess={vi.fn()} features={features} />);
    expect(screen.queryByText(/Continue with/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Forgot/ })).not.toBeInTheDocument();
  });

  it('limits the name to what the server takes and shows its refusal', async () => {
    signUp.mockResolvedValue({ error: { message: 'A name has at most 100 characters.' } });
    render(<LoginForm onSuccess={vi.fn()} initialMode="sign-up" />);
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '100');
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A name has at most 100 characters.');
  });

  it('asks to verify the address after sign-up instead of signing in', async () => {
    signUp.mockResolvedValue({ error: null });
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} features={{ ...features, emailVerification: true }} />);
    expect(screen.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/forgot-password');
    await userEvent.click(screen.getByRole('button', { name: /create one/i }));
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('status')).toHaveTextContent('verification link to a@b.co');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('password reset forms', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requests a reset link and gives the same answer for any address', async () => {
    requestPasswordReset.mockResolvedValue({ error: null });
    render(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: 'a@b.co',
      redirectTo: `${location.origin}/reset-password`,
    });
    expect(await screen.findByRole('status')).toHaveTextContent('If an account exists');
  });

  it('sets the new password with the token and reports a bad token', async () => {
    resetPassword.mockResolvedValueOnce({ error: { message: 'Invalid token' } });
    const onDone = vi.fn();
    render(<ResetPasswordForm token="tok" onDone={onDone} />);
    await userEvent.type(screen.getByLabelText('New password'), 'a brand new password');
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(resetPassword).toHaveBeenCalledWith({ newPassword: 'a brand new password', token: 'tok' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid token');
    expect(onDone).not.toHaveBeenCalled();

    resetPassword.mockResolvedValueOnce({ error: null });
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('explains a link without a token', () => {
    render(<ResetPasswordForm token={undefined} onDone={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('missing its token');
  });
});

describe('AccountsTable', () => {
  it('lists accounts with formatted balances', () => {
    render(<AccountsTable accounts={[account]} />);
    expect(screen.getByRole('cell', { name: 'Checking' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /100\.50/ })).toBeInTheDocument();
  });
  it('shows an empty state', () => {
    render(<AccountsTable accounts={[]} />);
    expect(screen.getByText('No accounts yet.')).toBeInTheDocument();
  });
});

describe('TransactionsTable', () => {
  it('shows expenses as negative with the account name', () => {
    render(
      <TransactionsTable accounts={[account]} categories={[]} initialPage={{ items: [tx({})], nextCursor: null }} />,
    );
    expect(screen.getByRole('cell', { name: 'Checking' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /^\u2212USD\s12\.50$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('appends the next page and hides the button at the end', async () => {
    const loadPage = vi
      .fn()
      .mockResolvedValue({ items: [tx({ id: 't2', note: 'Rent', type: 'income' })], nextCursor: null });
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        filters={{ accountId: 'a1' }}
        initialPage={{ items: [tx({})], nextCursor: '1:t1' }}
        loadPage={loadPage}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadPage).toHaveBeenCalledWith({ accountId: 'a1', cursor: '1:t1' });
    expect(await screen.findByRole('cell', { name: 'Rent' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});

describe('TransactionsTable markers', () => {
  it('marks a planned row and an excluded row with text, and leaves other rows unmarked', () => {
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{
          items: [
            tx({ id: 'p', note: 'Rent', isPlanned: true }),
            tx({ id: 'x', note: 'Gift', excludeFromStats: true }),
            tx({ id: 'n', note: 'Coffee' }),
          ],
          nextCursor: null,
        }}
      />,
    );
    const row = (name: RegExp) => screen.getByRole('row', { name });
    expect(within(row(/Rent/)).getByText('Planned')).toBeVisible();
    expect(within(row(/Rent/)).queryByText('Excluded from statistics')).not.toBeInTheDocument();
    expect(within(row(/Gift/)).getByText('Excluded from statistics')).toBeInTheDocument();
    expect(within(row(/Gift/)).queryByText('Planned')).not.toBeInTheDocument();
    expect(within(row(/Coffee/)).queryByText('Planned')).not.toBeInTheDocument();
    expect(within(row(/Coffee/)).queryByText('Excluded from statistics')).not.toBeInTheDocument();
  });
});

describe('TransactionsTable recurring marker', () => {
  const rent = { id: 'r1', name: 'Rent' } as RecurringPaymentDto;
  const paying = (id: string, note: string, recurringId: string) =>
    tx({ id, note, recurringId, occurrenceDate: '2026-01-31' });

  it('names the recurring payment and the occurrence day on a row that pays one', () => {
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        recurringPayments={[rent]}
        initialPage={{
          items: [paying('p', 'Landlord', 'r1'), paying('g', 'Gym', 'gone'), tx({ id: 'n', note: 'Coffee' })],
          nextCursor: null,
        }}
      />,
    );
    const row = (name: RegExp) => screen.getByRole('row', { name });
    expect(row(/Landlord/)).toHaveTextContent('Recurring: Rent, 31 Jan 2026');
    // A recurring payment the page could not name still shows that the row pays one.
    expect(row(/Gym/)).toHaveTextContent('Recurring: Recurring payment, 31 Jan 2026');
    expect(row(/Coffee/)).not.toHaveTextContent('Recurring');
  });
});

describe('TransactionsTable actions', () => {
  it('shows the category and a Move to trash menu item, and reports the clicked row', async () => {
    const onTrash = vi.fn();
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[{ id: 'c1', name: 'Food', color: '#000000', type: 'custom', archived: false, parentId: null }]}
        initialPage={{ items: [tx({ categoryId: 'c1' })], nextCursor: null }}
        onTrash={onTrash}
      />,
    );
    expect(screen.getByRole('cell', { name: 'Food' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for transaction Coffee' }));
    expect(screen.queryByRole('menuitem', { name: /Edit|Restore/ })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to trash' }));
    expect(onTrash).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
  });

  it('loads further pages from the trash and offers Restore', async () => {
    const loadPage = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        filters={{ trashed: true }}
        initialPage={{ items: [tx({})], nextCursor: 'x' }}
        onRestore={vi.fn()}
        loadPage={loadPage}
        emptyText="The trash is empty."
      />,
    );
    expect(screen.getByRole('button', { name: 'Restore transaction Coffee' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadPage).toHaveBeenCalledWith({ trashed: true, cursor: 'x' });
  });
});

describe('TransactionsTable selection', () => {
  const selectionFor = (selected: string[]) => ({
    selected: new Set(selected),
    onToggle: vi.fn(),
    onToggleAll: vi.fn(),
  });

  it('ticks single rows and all rows of the page', async () => {
    const selection = selectionFor([]);
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({}), tx({ id: 't2', note: 'Rent' })], nextCursor: null }}
        selection={selection}
      />,
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select transaction Rent' }));
    expect(selection.onToggle).toHaveBeenCalledWith('t2');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all transactions on this page' }));
    expect(selection.onToggleAll).toHaveBeenCalledWith(['t1', 't2'], true);
  });

  it('shows ticked rows as checked, and the header as checked once every row is', () => {
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({})], nextCursor: null }}
        selection={selectionFor(['t1'])}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Select transaction Coffee' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select all transactions on this page' })).toBeChecked();
  });
});

describe('AccountsTable actions', () => {
  it('shows the status and reports the clicked action with its account', async () => {
    const onAction = vi.fn();
    render(<AccountsTable accounts={[{ ...account, status: 'archived' }]} onAction={onAction} />);
    expect(screen.getByRole('cell', { name: 'Archived' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Archive account/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for account Checking' }));
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Unarchive' }));
    expect(onAction).toHaveBeenCalledWith('unarchive', expect.objectContaining({ id: 'a1' }));
  });

  it('shows no action buttons without a handler', () => {
    render(<AccountsTable accounts={[account]} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('TransactionsTable transfer legs', () => {
  it('marks transfer legs, names their actions after the transfer, offers no bulk selection, and trashes them', async () => {
    const onEdit = vi.fn();
    const onTrash = vi.fn();
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({ transferId: 'tr1', note: null })], nextCursor: null }}
        onEdit={onEdit}
        onTrash={onTrash}
        selection={{ selected: new Set(), onToggle: vi.fn(), onToggleAll: vi.fn() }}
      />,
    );
    expect(screen.getByText('Transfer')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Select transaction/ })).not.toBeInTheDocument();
    // The leg opens the "Edit transfer" dialog, so its button says "transfer". With no note it is named by what is
    // on screen: only the sending leg is listed here.
    await userEvent.click(screen.getByRole('button', { name: 'Edit transfer USD\u00a012.50 sent from Checking' }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ transferId: 'tr1' }), [
      expect.objectContaining({ transferId: 'tr1' }),
    ]);
    await userEvent.click(
      screen.getByRole('button', { name: 'More actions for transfer USD\u00a012.50 sent from Checking' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to trash' }));
    expect(onTrash).toHaveBeenCalledWith(expect.objectContaining({ transferId: 'tr1' }));
  });

  it('offers Delete permanently for a trashed leg only, with both legs of its transfer', async () => {
    const onDeleteTransfer = vi.fn();
    const sent = tx({ id: 'sent', transferId: 'tr1', note: 'Rent', type: 'expense' });
    const received = tx({ id: 'received', transferId: 'tr1', note: 'Rent', type: 'income' });
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        filters={{ trashed: true }}
        initialPage={{ items: [sent, tx({}), received], nextCursor: null }}
        onRestore={vi.fn()}
        onDeleteTransfer={onDeleteTransfer}
      />,
    );
    expect(screen.queryByRole('button', { name: 'More actions for transaction Coffee' })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'More actions for transfer Rent' })[0]!);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete permanently' }));
    expect(onDeleteTransfer).toHaveBeenCalledWith(sent, [sent, received]);
  });

  it('names legs without a note by the amount and both accounts, the same on every action', async () => {
    const card: AccountDto = { ...account, id: 'a2', name: 'Credit card', currencyCode: 'EUR' };
    const sent = tx({ id: 'sent', transferId: 'tr1', note: null, type: 'expense', amount: '2340.1' });
    const received = tx({
      id: 'received',
      transferId: 'tr1',
      note: null,
      type: 'income',
      accountId: 'a2',
      currencyCode: 'EUR',
      amount: '540',
    });
    const onEdit = vi.fn();
    const { unmount } = render(
      <TransactionsTable
        accounts={[account, card]}
        categories={[]}
        initialPage={{ items: [received, sent], nextCursor: null }}
        onEdit={onEdit}
        onTrash={vi.fn()}
      />,
    );
    // Amounts carry a no-break space between the code and the figure, as `Money` shows them.
    const name = 'transfer USD\u00a02,340.10 from Checking to Credit card';
    expect(screen.getAllByRole('button', { name: `Edit ${name}` })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: `More actions for ${name}` })).toHaveLength(2);
    await userEvent.click(screen.getAllByRole('button', { name: `Edit ${name}` })[0]!);
    expect(onEdit).toHaveBeenCalledWith(received, [received, sent]);
    unmount();

    render(
      <TransactionsTable
        accounts={[account, card]}
        categories={[]}
        filters={{ trashed: true }}
        initialPage={{ items: [received], nextCursor: null }}
        onRestore={vi.fn()}
        onDeleteTransfer={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Restore transfer EUR\u00a0540.00 received in Credit card' }),
    ).toBeVisible();
  });
});

describe('DashboardView', () => {
  const overview: OverviewDto = {
    month: '2026-03',
    currencyCode: 'USD',
    netWorth: '1484.5',
    totals: { month: '2026-03', income: '1010', expense: '95.5', net: '914.5' },
    byCategory: [
      { categoryId: 'c1', amount: '50.5' },
      { categoryId: null, amount: '15' },
    ],
    trend: [
      { month: '2026-02', income: '0', expense: '30', net: '-30' },
      { month: '2026-03', income: '1010', expense: '95.5', net: '914.5' },
    ],
    netWorthTrend: [
      { month: '2026-02', netWorth: '570' },
      { month: '2026-03', netWorth: '1484.5' },
    ],
  };
  const categories = [{ id: 'c1', name: 'Food', parentId: null, type: 'custom', archived: false }] as CategoryDto[];
  const recent = [tx({ categoryId: 'c1' }), tx({ id: 't2', type: 'income', amount: '300', note: null })];
  const budget: BudgetDto = {
    month: '2026-03',
    currencyCode: 'USD',
    lines: [
      {
        id: 'b1',
        name: 'Food',
        categoryIds: ['c1'],
        carry: 'none',
        groupId: null,
        note: null,
        assigned: '40',
        carriedIn: '0',
        spent: '50.5',
        remaining: '-10.5',
      },
    ],
    groups: [],
    note: null,
    pace: { day: 0, days: 30, daysLeft: 30, spentPercent: null, expectedPercent: null, basis: 'elapsed', state: null },
    unbudgeted: '15',
    totals: { assigned: '40', carriedIn: '0', spent: '50.5', remaining: '-10.5' },
  };
  const goals: GoalDto[] = [
    {
      id: 'g1',
      name: 'Car',
      currencyCode: 'USD',
      targetAmount: '1000',
      targetDate: '2027-01-15',
      status: 'active',
      accounts: [],
      backed: '250',
      remaining: '750',
      percent: 25,
      progress: 'in_progress',
      monthlyNeeded: null,
    },
  ];
  const rules: RecurringPaymentDto[] = [
    {
      id: 'r1',
      name: 'Rent',
      accountId: 'a1',
      categoryId: null,
      type: 'expense',
      amount: '800',
      refAmount: '800',
      note: null,
      unit: 'month',
      interval: 1,
      startDate: '2026-03-01',
      endDate: null,
      nextDate: '2026-03-01',
      autoRecord: false,
      status: 'active',
      paymentCount: 0,
      variableAmount: false,
      currencyCode: 'USD',
      occurrenceTotal: null,
      kind: 'subscription',
    },
  ];
  const card: AccountDto = {
    ...account,
    id: 'a2',
    name: 'Card',
    category: 'credit-card',
    currentBalance: '-600',
    refCurrentBalance: '-600',
    creditLimit: '1000',
    refCreditLimit: '1000',
  };

  const fire: FireDto = {
    status: 'ready',
    assumptions: FIRE_DEFAULTS,
    saved: '1484.5',
    target: '1000000',
    annualSpending: '40000',
    monthlyContribution: '914.5',
    monthsUsed: 3,
    progressPct: 0.1,
    eta: { months: 400, years: 33, remainingMonths: 4, date: '2059-07', age: null },
    milestones: [],
    nextMilestone: { pct: 25, amount: '250000', hitMonth: 200, date: '2043-11', reached: false },
    reached: null,
    unreachable: null,
    warnings: [],
  };

  function View({ accounts = [account, card] }: { accounts?: AccountDto[] }) {
    return (
      <div data-testid="page">
        <DashboardView
          overview={overview}
          categories={categories}
          recent={recent}
          groups={[]}
          accounts={accounts}
          tags={[]}
          payees={[]}
          budget={budget}
          comparison={null}
          watchlist={null}
          layout={resolveLayout(null)}
          goals={goals}
          rules={rules}
          loadedOn="2026-03-10"
          fire={fire}
        />
      </div>
    );
  }

  /** The widgets, by their names, in DOM order. */
  const widgets = () =>
    [...document.querySelectorAll('[data-widget]')].map((widget) =>
      widget.getAttribute('aria-labelledby')
        ? document.getElementById(widget.getAttribute('aria-labelledby')!)?.textContent
        : null,
    );

  const NAMES = [
    'Net worth',
    'Latest transactions',
    'Cash flow',
    'Expenses structure',
    'Categories watchlist',
    'Recurring',
    'Budget',
    'Goals',
    'Credit utilization',
    'FIRE progress',
    'Balance trend',
    'Trackers',
    'Assets and liabilities',
  ];

  it('shows the thirteen widgets as regions, in order, with no summary strip', async () => {
    await renderPage(<View />);
    expect(widgets()).toEqual(NAMES);
    for (const name of NAMES) expect(screen.getByRole('region', { name })).toHaveAttribute('data-variant', 'layer');
    expect(screen.queryByRole('region', { name: 'Summary' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Net worth' })).toHaveTextContent('USD 1,484.50');
    expect(screen.getByRole('region', { name: 'Latest transactions' })).toHaveTextContent('FoodChecking');
  });

  it('asks for an account first instead of showing empty widgets', async () => {
    await renderPage(<View accounts={[]} />);
    expect(screen.getByTestId('page')).toHaveTextContent('Add an account first to see your dashboard.');
    expect(screen.getByRole('link', { name: 'Add an account' })).toHaveAttribute('href', '/accounts');
    expect(document.querySelector('[data-widget]')).toBeNull();
  });

  it('masks every figure while amounts are hidden, and keeps the percentages', async () => {
    await renderPage(
      <HideAmountsProvider initialHidden>
        <View />
      </HideAmountsProvider>,
    );
    const page = screen.getByTestId('page');
    expect(page.textContent).not.toMatch(/[A-Z]{3}\s\d/);
    expect(page).not.toHaveTextContent(/overspent|over limit/);
    expect(screen.getByRole('region', { name: 'Credit utilization' })).toHaveTextContent('••••share hidden');
    const centre = screen.getByRole('img', { name: 'Spending structure chart' }).nextElementSibling!;
    expect(centre).toHaveTextContent('Total••••');
    expect(screen.getByRole('region', { name: 'FIRE progress' })).toHaveTextContent('••••of FIRE number');
    expect(screen.getByRole('img', { name: 'FIRE progress hidden' })).toBeInTheDocument();
    expect(page).toHaveTextContent('+160.4%');
    expect(page).toHaveTextContent('90.5%');
    expect(page).toHaveTextContent('77.1%');
  });
});

describe('ConfirmDialog', () => {
  it('shows a failed action inside the dialog, where it can be seen and heard', () => {
    render(
      <ConfirmDialog
        open
        title="Delete payee Shop?"
        confirmLabel="Delete payee"
        error="The payee could not be deleted."
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Delete payee Shop?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The payee could not be deleted.');
  });

  it('puts focus on Cancel when it opens, so Enter does not confirm', () => {
    render(
      <ConfirmDialog
        open
        title="Delete payee Shop?"
        confirmLabel="Delete payee"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('shows no alert while nothing has failed', () => {
    render(
      <ConfirmDialog
        open
        title="Delete payee Shop?"
        confirmLabel="Delete payee"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Card', () => {
  it('renders the plain card by default', () => {
    render(<Card>Body</Card>);
    expect(screen.getByText('Body')).toHaveAttribute('data-variant', 'default');
  });

  it('renders the layer card with its header strip and content panel', () => {
    render(
      <Card variant="layer" aria-label="Widget">
        <CardHeader>
          <CardTitle>Spending</CardTitle>
        </CardHeader>
        <CardContent>Panel</CardContent>
      </Card>,
    );
    expect(screen.getByLabelText('Widget')).toHaveAttribute('data-variant', 'layer');
    expect(screen.getByText('Panel')).toHaveAttribute('data-slot', 'card-content');
  });
});

describe('Badge', () => {
  it('has status variants', () => {
    render(<Badge variant="success">Paid</Badge>);
    expect(screen.getByText('Paid')).toHaveAttribute('data-variant', 'success');
  });
});

describe('Money colour', () => {
  it('colours an income flow only when it is above zero, where it has its "+"', () => {
    const { container } = render(
      <>
        <Money amount="5" currency="USD" flow="in" />
        <Money amount="0" currency="USD" flow="in" />
      </>,
    );
    const [income, zero] = container.querySelectorAll('[data-slot="money"]');
    expect(income).toHaveTextContent(/^\+USD/);
    expect(income).toHaveClass('text-success');
    expect(zero).toHaveTextContent(/^USD\s0\.00$/);
    expect(zero).not.toHaveClass('text-success');
  });
});
