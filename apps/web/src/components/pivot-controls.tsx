import { useNavigate, useSearch } from '@tanstack/react-router';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { MEASURE_LABELS, parsePivotSearch, pivotView, ROWS_LABELS, type PivotShape } from '~/lib/pivot-report';

import { PIVOT_MEASURES, PIVOT_ROW_DIMENSIONS } from '@mt/shared';
import type { PivotMeasure, PivotRowDimension } from '@mt/shared';

/** What the pivot's rows are and what its cells sum. Both choices go into the URL (`rows`, `measure`). */
export function PivotControls() {
  const navigate = useNavigate();
  const view = pivotView(parsePivotSearch(useSearch({ strict: false })));

  function show(change: Partial<PivotShape>) {
    void navigate({ to: '.', search: (previous) => ({ ...previous, ...change }), resetScroll: false });
  }

  return (
    <>
      <Select value={view.rows} onValueChange={(rows) => show({ rows: rows as PivotRowDimension })}>
        <SelectTrigger aria-label="Rows" className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PIVOT_ROW_DIMENSIONS.map((rows) => (
            <SelectItem key={rows} value={rows}>
              {ROWS_LABELS[rows].many}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Measure"
        value={view.measure}
        onValueChange={(measure) => {
          // Radix sends an empty value when the item that is on is pressed again; one item always stays on.
          if (measure) show({ measure: measure as PivotMeasure });
        }}
      >
        {PIVOT_MEASURES.map((measure) => (
          <ToggleGroupItem key={measure} value={measure}>
            {MEASURE_LABELS[measure]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </>
  );
}
