import { render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LocalDate, LocalDateTime } from '~/components/local-date-time';
import { formatDateTime, formatLocalDate } from '~/lib/format';

const MOMENT = '2026-12-03T20:32:00.000Z';

describe('formatDateTime', () => {
  it('formats a moment in the given time zone', () => {
    expect(formatDateTime(MOMENT, 'UTC')).toBe('3 Dec 2026, 20:32');
    expect(formatDateTime(MOMENT, 'Europe/Warsaw')).toBe('3 Dec 2026, 21:32');
    expect(formatDateTime(MOMENT, 'Pacific/Kiritimati')).toBe('4 Dec 2026, 10:32');
  });

  it('returns a value that is not a moment as it is', () => {
    expect(formatDateTime('soon')).toBe('soon');
  });
});

describe('LocalDateTime', () => {
  it('renders only invisible sizers on the server: the moment in UTC, 12 hours earlier and 14 hours later', () => {
    const html = renderToString(<LocalDateTime value={MOMENT} />);
    expect(html).toContain(`dateTime="${MOMENT}"`);
    expect(html.match(/<span/g)).toHaveLength(3);
    // The sizers cover the day before and after, for zones from -12:00 to +14:00.
    expect(html).toContain('3 Dec 2026, 08:32');
    expect(html).toContain('3 Dec 2026, 20:32');
    expect(html).toContain('4 Dec 2026, 10:32');
    expect(html.match(/aria-hidden="true" class="invisible/g)).toHaveLength(3);
  });

  it('shows the moment in the reader time zone once rendered in the browser', () => {
    const { container } = render(<LocalDateTime value={MOMENT} />);
    const shown = container.querySelectorAll('time > span:not([aria-hidden])');
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveTextContent(formatDateTime(MOMENT));
  });
});

describe('formatLocalDate', () => {
  it('gives the day a moment falls on in the given time zone', () => {
    expect(formatLocalDate(MOMENT, 'UTC')).toBe('3 Dec 2026');
    expect(formatLocalDate(MOMENT, 'Pacific/Kiritimati')).toBe('4 Dec 2026');
  });
});

describe('LocalDate', () => {
  it('holds its place on the server with the days the moment can fall on', () => {
    const html = renderToString(<LocalDate value={MOMENT} />);
    expect(html).toContain(`dateTime="${MOMENT}"`);
    expect(html.match(/aria-hidden="true" class="invisible/g)).toHaveLength(3);
    expect(html).toContain('4 Dec 2026');
    expect(html).not.toContain(', 20:32');
  });

  it("shows the day in the reader's time zone once rendered in the browser", () => {
    const { container } = render(<LocalDate value={MOMENT} />);
    expect(container.querySelector('time > span:not([aria-hidden])')?.textContent).toBe(formatLocalDate(MOMENT));
  });
});
