import { describe, expect, it } from 'vitest';
import {
  filterTrackers,
  groupTrackers,
  trackerDatesText,
  trackerStatusText,
  trackerTimeStatus,
} from '~/lib/tracker-status';

const TODAY = '2026-12-09';
const dates = (startDate: string | null, endDate: string | null) => ({ startDate, endDate });
const text = (startDate: string | null, endDate: string | null) =>
  trackerStatusText(trackerTimeStatus(dates(startDate, endDate), TODAY));

describe('trackerTimeStatus', () => {
  it('counts the days left of an active tracker, the end day included', () => {
    expect(text('2026-12-01', '2026-12-09')).toBe('Last day');
    expect(text('2026-12-01', '2026-12-10')).toBe('1 day left');
    expect(text('2026-12-01', '2026-12-31')).toBe('22 days left');
    // The start day itself is in.
    expect(trackerTimeStatus(dates('2026-12-09', '2026-12-31'), TODAY)).toEqual({ kind: 'active', daysLeft: 22 });
  });

  it('has no badge for an active tracker without an end', () => {
    expect(trackerTimeStatus(dates('2026-11-01', null), TODAY)).toEqual({ kind: 'active', daysLeft: null });
    expect(text('2026-11-01', null)).toBeNull();
    expect(trackerTimeStatus(dates(null, '2026-12-20'), TODAY).kind).toBe('active');
  });

  it('says when an upcoming tracker starts', () => {
    expect(text('2026-12-10', '2026-12-31')).toBe('Starts tomorrow');
    expect(text('2026-12-19', null)).toBe('Starts in 10 days');
    expect(trackerTimeStatus(dates('2026-12-10', null), TODAY)).toEqual({ kind: 'upcoming', daysUntil: 1 });
  });

  it('ends after its end day, and has no status without dates', () => {
    expect(text('2026-11-01', '2026-12-08')).toBe('Ended');
    expect(text(null, '2026-12-08')).toBe('Ended');
    expect(trackerTimeStatus(dates(null, null), TODAY)).toEqual({ kind: 'noDates' });
    expect(text(null, null)).toBeNull();
  });

  it('counts calendar days across a change of year and a leap day', () => {
    expect(text('2026-12-01', '2027-01-01')).toBe('23 days left');
    expect(trackerStatusText(trackerTimeStatus(dates('2028-02-01', '2028-03-01'), '2028-02-28'))).toBe('2 days left');
  });
});

describe('groupTrackers', () => {
  const tracker = (id: string, startDate: string | null, endDate: string | null, archived = false) => ({
    id,
    startDate,
    endDate,
    archived,
  });

  it('lists Active, Upcoming, No dates, Ended, then Archived, keeping the API order within a group', () => {
    const groups = groupTrackers(
      [
        tracker('ended', '2026-11-01', '2026-11-30'),
        tracker('archived-active', '2026-12-01', null, true),
        tracker('no-dates', null, null),
        tracker('active-2', '2026-12-01', '2026-12-31'),
        tracker('upcoming', '2027-01-01', null),
        tracker('active-1', null, '2026-12-09'),
      ],
      TODAY,
    );
    expect(groups.map(({ group, trackers }) => [group, trackers.map((t) => t.id)])).toEqual([
      ['active', ['active-2', 'active-1']],
      ['upcoming', ['upcoming']],
      ['noDates', ['no-dates']],
      ['ended', ['ended']],
      ['archived', ['archived-active']],
    ]);
  });

  it('leaves out empty groups', () => {
    expect(groupTrackers([tracker('a', null, null)], TODAY).map((g) => g.group)).toEqual(['noDates']);
    expect(groupTrackers([], TODAY)).toEqual([]);
  });
});

describe('trackerDatesText', () => {
  it('names the range, an open end, a single day, or nothing', () => {
    expect(trackerDatesText(dates('2026-12-01', '2026-12-31'))).toBe('1 Dec 2026 – 31 Dec 2026');
    expect(trackerDatesText(dates('2026-12-01', null))).toBe('From 1 Dec 2026');
    expect(trackerDatesText(dates(null, '2026-12-31'))).toBe('Until 31 Dec 2026');
    expect(trackerDatesText(dates('2026-12-24', '2026-12-24'))).toBe('24 Dec 2026');
    expect(trackerDatesText(dates(null, null))).toBeNull();
  });
});

describe('filterTrackers', () => {
  const list = [
    { id: 'a', autoAdd: true },
    { id: 'b', autoAdd: false },
  ];
  it('keeps all, the auto-add ones or the hand-picked ones', () => {
    expect(filterTrackers(list, 'all').map((t) => t.id)).toEqual(['a', 'b']);
    expect(filterTrackers(list, 'auto').map((t) => t.id)).toEqual(['a']);
    expect(filterTrackers(list, 'picked').map((t) => t.id)).toEqual(['b']);
  });
});
