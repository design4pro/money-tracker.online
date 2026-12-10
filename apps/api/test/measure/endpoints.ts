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
  /** Printed under the figures when the endpoint cannot be asked for the whole range. */
  note?: string;
}

/** What `pnpm measure:analytics` measures: add an endpoint with one entry here. */
export const ENDPOINTS: Endpoint[] = [
  {
    name: 'overview',
    path: (r) => `/analytics/overview?month=${r.to.slice(0, 7)}&months=${Math.min(r.months, 24)}`,
    note: 'takes at most 24 months, so its "all time" is the last 24.',
  },
  {
    name: 'spending-by-category (month)',
    path: (r) => `/analytics/spending-by-category?month=${r.to.slice(0, 7)}`,
    note: 'takes one month (compared with the one before), so both ranges send the same request.',
  },
  {
    name: 'pivot (tags by month)',
    path: (r) => `/analytics/pivot?from=${r.from}&to=${r.to}&granularity=month&rows=tag&measure=expense`,
  },
];
