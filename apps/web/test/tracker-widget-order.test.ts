import { describe, expect, it } from 'vitest';
import { widgetTrackers } from '~/lib/tracker-status';

import type { TrackerDto } from '@mt/shared';

const TODAY = '2026-03-10';

const tracker = (name: string, over: Partial<TrackerDto> = {}) =>
  ({
    name,
    archived: false,
    startDate: null,
    endDate: null,
    limit: { amount: '100', currencyCode: 'USD' },
    usedPercent: 50,
    ...over,
  }) as TrackerDto;

const names = (trackers: TrackerDto[]) => widgetTrackers(trackers, TODAY).map(({ name }) => name);

describe("the Trackers widget's order", () => {
  it('puts trackers that have not ended first, whatever their share', () => {
    expect(
      names([
        tracker('Past', { endDate: '2026-03-09', usedPercent: 180 }),
        tracker('Last day', { endDate: TODAY, usedPercent: 10 }),
        tracker('Upcoming', { startDate: '2026-04-01', usedPercent: 0 }),
      ]),
    ).toEqual(['Last day', 'Upcoming', 'Past']);
  });

  it('orders by Used share, highest first', () => {
    expect(
      names([
        tracker('Low', { usedPercent: 12.5 }),
        tracker('Over', { usedPercent: 130 }),
        tracker('Refunded', { usedPercent: -20 }),
        tracker('Near', { usedPercent: 90 }),
      ]),
    ).toEqual(['Over', 'Near', 'Low', 'Refunded']);
  });

  it('puts trackers without a limit last, after one whose share is unknown for lack of a rate', () => {
    expect(
      names([
        tracker('Open', { limit: null, usedPercent: null }),
        tracker('No rate', { usedPercent: null }),
        tracker('Refunded', { usedPercent: -20 }),
      ]),
    ).toEqual(['Refunded', 'No rate', 'Open']);
  });

  it('breaks ties by name', () => {
    expect(
      names([
        tracker('Beta'),
        tracker('Alpha'),
        tracker('Zulu', { limit: null, usedPercent: null }),
        tracker('Kilo', { limit: null, usedPercent: null }),
      ]),
    ).toEqual(['Alpha', 'Beta', 'Kilo', 'Zulu']);
  });

  it('leaves archived trackers out', () => {
    expect(names([tracker('Old', { archived: true, usedPercent: 200 }), tracker('Live')])).toEqual(['Live']);
  });

  it('keeps at most 5', () => {
    const trackers = [10, 20, 30, 40, 50, 60, 70].map((share) => tracker(`T${share}`, { usedPercent: share }));
    expect(names(trackers)).toEqual(['T70', 'T60', 'T50', 'T40', 'T30']);
  });
});
