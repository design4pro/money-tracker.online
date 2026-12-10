// Grouping and scoring rules follow MoneyMatter's subscription candidate detection (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import { occurrenceAt, type Recurrence } from './recurrence';

export interface CandidateRow {
  id: string;
  /** `YYYY-MM-DD`, UTC. */
  date: string;
  /** Unsigned decimal in `currencyCode`. */
  amount: string;
  currencyCode: string;
  accountId: string;
  type: 'income' | 'expense';
  note: string | null;
  categoryId: string | null;
}

/** A repeating group of transactions that could become a recurring payment. */
export interface RecurringCandidateDto {
  /** Identifies the group (normalised note, account, currency, type) across requests. */
  signature: string;
  /** The most common note of the occurrences, as written. */
  name: string;
  type: 'income' | 'expense';
  accountId: string;
  currencyCode: string;
  /** Average of the occurrences, in `currencyCode`. */
  amount: string;
  unit: Recurrence['unit'];
  interval: number;
  /** The first occurrence of the schedule after `lastDate`. */
  startDate: string;
  /** The most common category of the occurrences; null on a tie or when none has one. */
  categoryId: string | null;
  occurrenceCount: number;
  lastDate: string;
  confidence: 'high' | 'medium' | 'low';
  /** Up to 10 of the occurrences, newest first. */
  transactionIds: string[];
}

export interface DetectCandidatesOptions {
  /** `YYYY-MM-DD`, UTC; rows dated later are not history yet. */
  today: string;
  /** Decimal places of each currency the rows use, by code. */
  currencyDecimals: Readonly<Record<string, number>>;
  /** True for a candidate to leave out; an excluded one takes no place among those returned. */
  exclude?: (candidate: RecurringCandidateDto) => boolean;
}

const MIN_OCCURRENCES = 3;
const MAX_AMOUNT_CV = 0.2;
const AMOUNT_BUCKET_TOLERANCE = 0.1;
const MAX_INTERVAL_CV = 0.5;
const MIN_FIXED_GAPS = 3;
const MIN_FIXED_DAYS = 7;
const MAX_FIXED_DAYS = 366;
const MAX_CANDIDATES = 50;
const MAX_NAME_LENGTH = 200;
const MAX_TRANSACTION_IDS = 10;

/**
 * A transaction note reduced to what stays the same between payments: lower case, without references of 6 or more
 * digits, dates and punctuation, with single spaces.
 */
export function normalizeNote(note: string): string {
  return note
    .normalize('NFC')
    .toLowerCase()
    .replace(/\b\d{6,}\b/g, '')
    .replace(/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type Cadence = Pick<Recurrence, 'unit' | 'interval'>;

/** An amount as a number, for the spread and bucket statistics only: it is never stored or shown. */
// oxlint-disable-next-line mt/money-no-float -- only compares amounts; the average is computed with big.js
const amountAsNumber = (row: CandidateRow) => Number(row.amount);
const dayNumber = (day: string) => Date.parse(day) / 86_400_000;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => sum(values) / values.length;

/** Standard deviation divided by the mean; 0 when the mean is 0. */
function variation(values: number[]): number {
  const average = mean(values);
  if (average === 0) return 0;
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2))) / average;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The rows whose amounts are close enough to be one payment: all of them, or the largest bucket of similar ones. */
function similarAmounts(rows: CandidateRow[]): CandidateRow[] | null {
  if (variation(rows.map(amountAsNumber)) <= MAX_AMOUNT_CV) return rows;
  const buckets: { rows: CandidateRow[]; total: number }[] = [];
  for (const row of [...rows].sort((a, b) => amountAsNumber(a) - amountAsNumber(b))) {
    const amount = amountAsNumber(row);
    const bucket = buckets.find(({ rows: members, total }) => {
      const average = total / members.length;
      return average > 0 && Math.abs(amount - average) / average <= AMOUNT_BUCKET_TOLERANCE;
    });
    if (bucket) {
      bucket.rows.push(row);
      bucket.total += amount;
    } else buckets.push({ rows: [row], total: amount });
  }
  const largest = buckets.sort((a, b) => b.rows.length - a.rows.length)[0]!.rows;
  return largest.length >= MIN_OCCURRENCES ? largest.sort(oldestFirst) : null;
}

const oldestFirst = (a: CandidateRow, b: CandidateRow) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/**
 * "Every N days" when all gaps are N days. Payments on one day of the month are a calendar cadence even when their
 * gaps match (the quarters from May to February are 92 days each), and 7 or 14 days are said in weeks.
 */
function fixedDayCadence(dates: string[], gaps: number[]): Cadence | null {
  const [days] = gaps;
  if (gaps.length < MIN_FIXED_GAPS || gaps.some((gap) => gap !== days)) return null;
  if (days! < MIN_FIXED_DAYS || days! > MAX_FIXED_DAYS || days === 7 || days === 14) return null;
  if (dates.every((date) => date.slice(8) === dates[0]!.slice(8))) return null;
  return { unit: 'day', interval: days! };
}

function cadenceOfMedian(days: number): Cadence {
  if (days <= 10) return { unit: 'week', interval: 1 };
  if (days <= 21) return { unit: 'week', interval: 2 };
  if (days <= 50) return { unit: 'month', interval: 1 };
  if (days <= 120) return { unit: 'month', interval: 3 };
  if (days <= 270) return { unit: 'month', interval: 6 };
  return { unit: 'year', interval: 1 };
}

/** The values that occur most often, in the order they first appear. */
function mostCommon<T>(values: T[]): T[] {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const most = Math.max(0, ...counts.values());
  return [...counts].filter(([, count]) => count === most).map(([value]) => value);
}

const confidenceLevel = (score: number) => (score >= 0.8 ? 'high' : score >= 0.5 ? 'medium' : 'low');

function toCandidate(signature: string, group: CandidateRow[], currencyDecimals: Readonly<Record<string, number>>) {
  const rows = similarAmounts(group);
  if (!rows) return null;
  const dates = rows.map((row) => row.date);
  const gaps = dates.slice(1).map((date, i) => dayNumber(date) - dayNumber(dates[i]!));
  const spread = variation(gaps);
  if (spread > MAX_INTERVAL_CV) return null;
  // Three decimals, so that float noise cannot move a score across a confidence threshold.
  const score = Math.round((0.4 * Math.min(1, rows.length / 12) + 0.6 * Math.max(0, 1 - spread)) * 1000) / 1000;
  const { type, accountId, currencyCode } = rows[0]!;
  const decimals = currencyDecimals[currencyCode];
  if (decimals === undefined) throw new Error(`No decimals given for currency ${currencyCode}`);
  const total = rows.reduce((acc, row) => acc.plus(row.amount), new Big(0));
  const cadence = fixedDayCadence(dates, gaps) ?? cadenceOfMedian(median(gaps));
  const lastDate = dates.at(-1)!;
  const categories = mostCommon(rows.flatMap((row) => row.categoryId ?? []));
  const candidate: RecurringCandidateDto = {
    signature,
    name: mostCommon(rows.map((row) => row.note!))[0]!.slice(0, MAX_NAME_LENGTH),
    type,
    accountId,
    currencyCode,
    amount: total.div(rows.length).round(decimals, Big.roundHalfUp).toFixed(),
    ...cadence,
    startDate: occurrenceAt({ startDate: lastDate, ...cadence }, 1),
    categoryId: categories.length === 1 ? categories[0]! : null,
    occurrenceCount: rows.length,
    lastDate,
    confidence: confidenceLevel(score),
    transactionIds: rows
      .slice(-MAX_TRANSACTION_IDS)
      .reverse()
      .map((row) => row.id),
  };
  return { candidate, score };
}

/** The repeating groups among `rows`, the most confident first. */
export function detectRecurringCandidates(
  rows: readonly CandidateRow[],
  { today, currencyDecimals, exclude }: DetectCandidatesOptions,
): RecurringCandidateDto[] {
  const groups = new Map<string, CandidateRow[]>();
  for (const row of rows.filter((r) => r.date <= today).sort(oldestFirst)) {
    const note = normalizeNote(row.note ?? '');
    if (!note) continue;
    // A normalised note holds no `|`, so the parts cannot run into each other.
    const signature = [note, row.accountId, row.currencyCode, row.type].join('|');
    const group = groups.get(signature);
    if (group) group.push(row);
    else groups.set(signature, [row]);
  }
  return [...groups]
    .filter(([, group]) => group.length >= MIN_OCCURRENCES)
    .flatMap(([signature, group]) => toCandidate(signature, group, currencyDecimals) ?? [])
    .filter(({ candidate }) => !exclude?.(candidate))
    .sort((a, b) => b.score - a.score || a.candidate.signature.localeCompare(b.candidate.signature))
    .slice(0, MAX_CANDIDATES)
    .map(({ candidate }) => candidate);
}

interface NamedPayment {
  name: string;
  accountId: string;
  type: 'income' | 'expense';
}

/**
 * True when a candidate and a recurring payment on the same account and of the same type are named alike: their
 * normalised names without spaces are equal or one contains the other.
 */
export function matchesRecurringName(candidate: NamedPayment, payment: NamedPayment): boolean {
  if (candidate.accountId !== payment.accountId || candidate.type !== payment.type) return false;
  const a = normalizeNote(candidate.name).replaceAll(' ', '');
  const b = normalizeNote(payment.name).replaceAll(' ', '');
  return a !== '' && b !== '' && (a.includes(b) || b.includes(a));
}
