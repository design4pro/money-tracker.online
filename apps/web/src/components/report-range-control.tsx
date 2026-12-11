import { useNavigate } from '@tanstack/react-router';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { Button } from '~/components/ui/button';
import { Calendar } from '~/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import {
  fitGranularity,
  formatRange,
  GRANULARITIES,
  GRANULARITY_LABELS,
  granularityProblem,
  matchPreset,
  presetRange,
  RANGE_PRESETS,
  type Granularity,
  type RangePreset,
  type ResolvedReportRange,
} from '~/lib/report-range';

import type { ReportRange } from '@mt/shared';

/** The calendar works in local dates; a report day is its year, month and date, whatever the time zone. */
function toDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date);
}

function toDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The report range and grouping of the Analytics page. Every choice goes into the URL (`from`, `to`, `granularity`),
 * so a reload, Back or a bookmark restores it. A new range keeps the grouping, or takes the next coarser one it fits.
 */
export function ReportRangeControl({
  range,
  today,
  earliestDate,
}: {
  range: ResolvedReportRange;
  today: string;
  earliestDate: string | null;
}) {
  const navigate = useNavigate();
  const preset = matchPreset(range, today, earliestDate);

  function show({ from, to }: ReportRange, granularity: Granularity = range.granularity) {
    const chosen = { from, to, granularity: fitGranularity({ from, to }, granularity) ?? 'year' };
    // The tab's own params stay; the `month` of an old link goes.
    // The page stays where it is, so the control keeps its place on screen with the focus on it.
    void navigate({
      to: '.',
      search: (previous) => ({ ...previous, ...chosen, month: undefined }),
      resetScroll: false,
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={preset ?? 'custom'}
        onValueChange={(value) => {
          if (value !== 'custom') show(presetRange(value as RangePreset, today, earliestDate));
        }}
      >
        <SelectTrigger aria-label="Range preset" className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RANGE_PRESETS.map(({ id, label }) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
          {!preset && <SelectItem value="custom">Custom range</SelectItem>}
        </SelectContent>
      </Select>
      <CustomRange range={range} today={today} onApply={show} />
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Group by"
        value={range.granularity}
        onValueChange={(value) => {
          // Radix sends an empty value when the item that is on is pressed again; one item always stays on.
          const granularity = value as Granularity | '';
          if (granularity && !granularityProblem(range, granularity)) show(range, granularity);
        }}
      >
        {GRANULARITIES.map((granularity) => {
          const problem = granularityProblem(range, granularity);
          // `aria-disabled`, not `disabled`: the item still takes the pointer and focus that open its tooltip.
          const item = (
            <ToggleGroupItem
              key={granularity}
              value={granularity}
              aria-disabled={problem ? true : undefined}
              className="aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground"
            >
              {GRANULARITY_LABELS[granularity]}
            </ToggleGroupItem>
          );
          if (!problem) return item;
          return (
            <Tooltip key={granularity}>
              <TooltipTrigger asChild>{item}</TooltipTrigger>
              <TooltipContent>{problem}</TooltipContent>
            </Tooltip>
          );
        })}
      </ToggleGroup>
    </div>
  );
}

/** A button that writes the range out and opens a calendar to pick any other: first day, last day, Apply. */
function CustomRange({
  range,
  today,
  onApply,
}: {
  range: ReportRange;
  today: string;
  onApply: (range: ReportRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<DateRange>();
  const written = formatRange(range);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // Each opening starts a new selection, so the first day clicked is the new first day.
        if (next) setPicked(undefined);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={`Custom range: ${written}`} className="font-normal tabular-nums">
          <CalendarDays aria-hidden="true" />
          {written}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Custom range" className="w-auto p-0">
        <Calendar
          mode="range"
          captionLayout="dropdown"
          startMonth={toDate(range.from < '1970-01-01' ? range.from : '1970-01-01')}
          endMonth={new Date(toDate(today).getFullYear() + 10, 11)}
          defaultMonth={toDate(range.from)}
          selected={picked}
          onSelect={setPicked}
        />
        <div className="flex justify-end p-3 pt-0">
          <Button
            size="sm"
            disabled={!picked?.from}
            onClick={() => {
              if (!picked?.from) return;
              setOpen(false);
              onApply({ from: toDay(picked.from), to: toDay(picked.to ?? picked.from) });
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
