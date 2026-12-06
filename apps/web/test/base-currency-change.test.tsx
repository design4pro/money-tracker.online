import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BaseCurrencyChangeDto } from '@mt/shared';

const { apiGet, apiSend, invalidate, route } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiSend: vi.fn(),
  invalidate: vi.fn(),
  route: { pathname: '/' },
}));
vi.mock('~/lib/api-client', () => ({ apiGet, apiSend }));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ invalidate }),
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: route.pathname } }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/settings">{children}</a>,
}));

import {
  BaseCurrencyChangeAlert,
  BaseCurrencyChangeProvider,
  changeErrorMessage,
  useBaseCurrencyChange,
} from '~/components/base-currency-change';

const change = (state: BaseCurrencyChangeDto['state'], accountsDone = 0): BaseCurrencyChangeDto => ({
  state,
  baseCurrencyCode: 'EUR',
  startedAt: '2026-12-06T10:00:00.000Z',
  accountsDone,
  accountsTotal: 3,
  skipped: 0,
});
const settings = (baseCurrencyChange: BaseCurrencyChangeDto | null) => ({ baseCurrencyChange });

function Probe() {
  const { status } = useBaseCurrencyChange();
  return <p data-testid="state">{status ? `${status.state}:${status.accountsDone}` : 'none'}</p>;
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

const mount = (initial: BaseCurrencyChangeDto | null) =>
  render(
    <BaseCurrencyChangeProvider initial={initial}>
      <Probe />
      <BaseCurrencyChangeAlert />
    </BaseCurrencyChangeProvider>,
  );

describe('BaseCurrencyChangeProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
    apiGet.mockReset();
    invalidate.mockReset();
    route.pathname = '/';
  });
  afterEach(() => {
    vi.useRealTimers();
    setHidden(false);
  });

  it('polls every 2 s while a change runs and updates the status', async () => {
    apiGet.mockResolvedValue(settings(change('running', 2)));
    mount(change('running', 1));
    expect(apiGet).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(apiGet).toHaveBeenCalledWith('/api/settings');
    expect(screen.getByTestId('state')).toHaveTextContent('running:2');
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(apiGet).toHaveBeenCalledTimes(3);
  });

  it('does not poll when nothing runs', async () => {
    mount(change('done', 3));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(apiGet).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stops polling while the tab is hidden and reads at once when it is visible again', async () => {
    apiGet.mockResolvedValue(settings(change('running', 1)));
    mount(change('running', 1));
    act(() => setHidden(true));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(apiGet).not.toHaveBeenCalled();
    await act(async () => setHidden(false));
    expect(apiGet).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it('invalidates the page data exactly once when the change is done, and stops polling', async () => {
    apiGet.mockResolvedValue(settings(change('done', 3)));
    mount(change('running', 2));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('state')).toHaveTextContent('done:3');
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it('invalidates once when the change is dropped', async () => {
    apiGet.mockResolvedValue(settings(null));
    mount(change('running', 2));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('state')).toHaveTextContent('none');
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('keeps the status when a poll fails and tries again', async () => {
    apiGet.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(settings(change('running', 2)));
    mount(change('running', 1));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('state')).toHaveTextContent('running:1');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('state')).toHaveTextContent('running:2');
  });

  it('shows the alert while running and for a failure, and nothing when done', () => {
    const { unmount } = mount(change('running', 1));
    expect(screen.getByRole('group', { name: 'Base currency change' })).toHaveTextContent(
      'Converting accounts to EUR: 1 of 3.',
    );
    unmount();
    const failed = mount({ ...change('failed', 1), error: 'revalue_failed' });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText(changeErrorMessage('revalue_failed'))).toBeInTheDocument();
    failed.unmount();
    mount(change('done', 3));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('BaseCurrencyChangeAlert on Settings', () => {
  const statuses = [
    ['running', change('running', 1)],
    ['failed', { ...change('failed', 1), error: 'revalue_failed' as const }],
  ] as const;

  afterEach(() => {
    route.pathname = '/';
  });

  it.each(statuses)('renders nothing for a %s change on /settings, with or without a trailing slash', (_, status) => {
    for (const pathname of ['/settings', '/settings/']) {
      route.pathname = pathname;
      const { container, unmount } = render(
        <BaseCurrencyChangeProvider initial={status}>
          <BaseCurrencyChangeAlert />
        </BaseCurrencyChangeProvider>,
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it.each(statuses)('renders the alert for a %s change on another page', (_, status) => {
    route.pathname = '/transactions';
    const { container } = render(
      <BaseCurrencyChangeProvider initial={status}>
        <BaseCurrencyChangeAlert />
      </BaseCurrencyChangeProvider>,
    );
    expect(container).not.toBeEmptyDOMElement();
  });
});

describe('changeErrorMessage', () => {
  it('never returns the code', () => {
    for (const code of ['revalue_failed', 'something_new', undefined]) {
      const message = changeErrorMessage(code);
      expect(message).not.toMatch(/_/);
      expect(message.length).toBeGreaterThan(10);
    }
  });
});
