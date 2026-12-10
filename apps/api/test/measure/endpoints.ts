/** A range a report is asked for: whole days in UTC, both included, and the number of months they touch. */
export interface Range {
  from: string;
  to: string;
  months: number;
}

export interface Endpoint {
  name: string;
  /** The path under `/api` that asks for the range, or for as much of it as the endpoint accepts. */
  path: (range: Range) => string;
}

/** What `pnpm measure:analytics` measures: one line per endpoint. */
export const ENDPOINTS: Endpoint[] = [
  // At most 24 months.
  { name: 'overview', path: (r) => `/analytics/overview?month=${r.to.slice(0, 7)}&months=${Math.min(r.months, 24)}` },
  // Takes one month (compared with the one before), whatever the range.
  { name: 'spending-by-category (month)', path: (r) => `/analytics/spending-by-category?month=${r.to.slice(0, 7)}` },
];
