import { act, render, screen } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocalToday } from '~/hooks/use-local-today';
import { localToday } from '~/lib/local-date';

describe('localToday', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    // Just after midnight UTC: Los Angeles is still on the previous day.
    ['2026-03-10T00:30:00Z', 'UTC', '2026-03-10'],
    ['2026-03-10T00:30:00Z', 'America/Los_Angeles', '2026-03-09'],
    ['2026-03-10T00:30:00Z', 'Pacific/Kiritimati', '2026-03-10'],
    // Just before midnight UTC: Kiritimati (UTC+14) is already on the next day.
    ['2026-03-09T23:30:00Z', 'UTC', '2026-03-09'],
    ['2026-03-09T23:30:00Z', 'America/Los_Angeles', '2026-03-09'],
    ['2026-03-09T23:30:00Z', 'Pacific/Kiritimati', '2026-03-10'],
    // Across a year boundary.
    ['2025-12-31T23:59:59Z', 'Pacific/Kiritimati', '2026-01-01'],
    ['2026-01-01T00:00:00Z', 'America/Los_Angeles', '2025-12-31'],
    ['2026-01-01T00:00:00Z', 'UTC', '2026-01-01'],
    // The last minute of the local day and the first of the next.
    ['2026-07-02T06:59:00Z', 'America/Los_Angeles', '2026-07-01'],
    ['2026-07-02T07:00:00Z', 'America/Los_Angeles', '2026-07-02'],
    ['2026-07-01T09:59:00Z', 'Pacific/Kiritimati', '2026-07-01'],
    ['2026-07-01T10:00:00Z', 'Pacific/Kiritimati', '2026-07-02'],
  ])('at %s in %s is %s', (now, timeZone, expected) => {
    vi.setSystemTime(new Date(now));
    expect(localToday(timeZone)).toBe(expected);
  });

  it("uses the runtime's own time zone by default", () => {
    vi.setSystemTime(new Date('2026-03-10T00:30:00Z'));
    expect(localToday()).toBe(localToday(Intl.DateTimeFormat().resolvedOptions().timeZone));
  });
});

describe('useLocalToday', () => {
  function Today() {
    return <span data-testid="today">{useLocalToday() ?? 'unknown'}</span>;
  }

  it('is unknown on the server, so the server render does not depend on its time zone', () => {
    expect(renderToString(<Today />)).toContain('unknown');
  });

  it('is the local date in a client render', () => {
    render(<Today />);
    expect(screen.getByTestId('today')).toHaveTextContent(localToday());
  });

  it('hydrates the server render without a mismatch and then shows the local date', async () => {
    const container = document.createElement('div');
    container.innerHTML = renderToString(<Today />);
    document.body.appendChild(container);
    const onRecoverableError = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, <Today />, { onRecoverableError });
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(container).toHaveTextContent(localToday());
    } finally {
      act(() => root?.unmount());
      consoleError.mockRestore();
      container.remove();
    }
  });
});
