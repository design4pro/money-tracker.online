import { describe, expect, it } from 'vitest';
import { labelPeriods, matchPreset, presetRange, resolveReportRange } from '~/lib/report-range';

const TODAY = '2026-03-15';

describe('resolveReportRange', () => {
  it('shows the last 12 whole months, monthly, without params', () => {
    expect(resolveReportRange({}, TODAY)).toEqual({ from: '2025-04-01', to: '2026-03-31', granularity: 'month' });
  });

  it('opens the 12 whole months ending at the month of an old ?month link', () => {
    expect(resolveReportRange({ month: '2024-02' }, TODAY)).toEqual({
      from: '2023-03-01',
      to: '2024-02-29',
      granularity: 'month',
    });
  });

  it('takes from, to and granularity over the month', () => {
    expect(
      resolveReportRange({ from: '2026-01-05', to: '2026-02-10', granularity: 'week', month: '2024-02' }, TODAY),
    ).toEqual({ from: '2026-01-05', to: '2026-02-10', granularity: 'week' });
  });

  it.each([
    ['a reversed range', { from: '2026-02-01', to: '2026-01-01' }],
    ['a day that does not exist', { from: '2026-02-30', to: '2026-03-01' }],
    ['only one end', { from: '2026-01-01' }],
    ['more years than any grouping holds', { from: '1000-01-01', to: '2026-01-01' }],
  ])('falls back to the default range for %s', (_name, search) => {
    expect(resolveReportRange(search, TODAY)).toEqual({ from: '2025-04-01', to: '2026-03-31', granularity: 'month' });
  });

  it('groups by the next coarser period when the asked one passes the cap', () => {
    expect(resolveReportRange({ from: '2000-01-01', to: '2026-01-01', granularity: 'week' }, TODAY).granularity).toBe(
      'month',
    );
  });
});

describe('presetRange', () => {
  it.each([
    ['this-month', '2026-03-01', '2026-03-31'],
    ['last-3-months', '2026-01-01', '2026-03-31'],
    ['last-6-months', '2025-10-01', '2026-03-31'],
    ['last-12-months', '2025-04-01', '2026-03-31'],
    ['this-year', '2026-01-01', '2026-03-15'],
    ['previous-year', '2025-01-01', '2025-12-31'],
    ['all-time', '2019-07-04', '2026-03-15'],
  ] as const)('%s', (preset, from, to) => {
    expect(presetRange(preset, TODAY, '2019-07-04')).toEqual({ from, to });
  });

  it('starts all time at this month when there are no figures, or only future ones', () => {
    expect(presetRange('all-time', TODAY, null)).toEqual({ from: '2026-03-01', to: TODAY });
    expect(presetRange('all-time', TODAY, '2027-01-01')).toEqual({ from: TODAY, to: TODAY });
  });
});

describe('matchPreset', () => {
  it('names the preset a range is, and nothing for a custom range', () => {
    expect(matchPreset({ from: '2025-01-01', to: '2025-12-31' }, TODAY, null)).toBe('previous-year');
    expect(matchPreset({ from: '2025-01-02', to: '2025-12-31' }, TODAY, null)).toBeUndefined();
  });
});

describe('labelPeriods', () => {
  const labels = (from: string, to: string, granularity: 'week' | 'month' | 'quarter' | 'year', starts: string[]) =>
    labelPeriods({
      from,
      to,
      granularity,
      periods: starts.map((periodStart) => ({ periodStart, periodEnd: to, income: '1', expense: '2', net: '-1' })),
    }).map(({ label, axisLabel }) => [label, axisLabel]);

  it('names months in full, with a short name on the axis', () => {
    expect(labels('2026-01-01', '2026-02-28', 'month', ['2026-01-01', '2026-02-01'])).toEqual([
      ['January 2026', 'Jan'],
      ['February 2026', 'Feb'],
    ]);
  });

  it('puts the year on the axis when the months span more than a year', () => {
    const starts = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 10));
    expect(labels('2025-01-01', '2026-01-31', 'month', starts)[12]).toEqual(['January 2026', 'Jan 2026']);
  });

  it('names a week by its Monday, also when the range starts later in it', () => {
    expect(labels('2026-01-01', '2026-01-04', 'week', ['2026-01-01'])).toEqual([['Week of 29 Dec 2025', '29 Dec']]);
  });

  it('names quarters and years', () => {
    expect(labels('2026-04-01', '2026-06-30', 'quarter', ['2026-04-01'])).toEqual([['Q2 2026', 'Q2 2026']]);
    expect(labels('2026-01-01', '2026-12-31', 'year', ['2026-01-01'])).toEqual([['2026', '2026']]);
  });
});
