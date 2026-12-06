// Formulas follow MoneyMatter's FIRE planner (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';
import { z } from 'zod';

import { monthsEndingAt } from './budgets';

/** How much of the regular FIRE number the target is: lean 70 %, regular 100 %, fat 150 %. */
export const FIRE_TARGET_TYPES = ['lean', 'regular', 'fat'] as const;
export type FireTargetType = (typeof FIRE_TARGET_TYPES)[number];

/**
 * The FIRE assumptions the user may change (preference `fire`, ADR-0005). Every field is optional; one that is
 * absent reads as its default. They are rates and a year, plain numbers: they shape the projection and are never a
 * balance, net worth or statistics figure.
 */
export const fireAssumptions = z.strictObject({
  /** The share of the target withdrawn a year, in percent. */
  withdrawalRatePct: z.number().min(1).max(10).optional(),
  /** The yearly nominal return of the assets, in percent. */
  expectedReturnPct: z.number().min(-10).max(30).optional(),
  /** The yearly inflation, in percent. */
  inflationPct: z.number().min(0).max(30).optional(),
  targetType: z.enum(FIRE_TARGET_TYPES).optional(),
  /** Used only to show the age at FIRE. */
  birthYear: z.number().int().min(1900).max(2100).optional(),
});
export type FireAssumptions = z.infer<typeof fireAssumptions>;

/** The assumptions with every field set; `birthYear` is `null` when none is given. */
export interface ResolvedFireAssumptions {
  withdrawalRatePct: number;
  expectedReturnPct: number;
  inflationPct: number;
  targetType: FireTargetType;
  birthYear: number | null;
}

export const FIRE_DEFAULTS: ResolvedFireAssumptions = {
  withdrawalRatePct: 4,
  expectedReturnPct: 8,
  inflationPct: 3,
  targetType: 'regular',
  birthYear: null,
};

/** The stored assumptions (or `null`) with a default for each field that is absent. */
export function resolveFireAssumptions(stored: FireAssumptions | null | undefined): ResolvedFireAssumptions {
  return {
    withdrawalRatePct: stored?.withdrawalRatePct ?? FIRE_DEFAULTS.withdrawalRatePct,
    expectedReturnPct: stored?.expectedReturnPct ?? FIRE_DEFAULTS.expectedReturnPct,
    inflationPct: stored?.inflationPct ?? FIRE_DEFAULTS.inflationPct,
    targetType: stored?.targetType ?? FIRE_DEFAULTS.targetType,
    birthYear: stored?.birthYear ?? FIRE_DEFAULTS.birthYear,
  };
}

/** The months of statistics the plan averages: the complete months before the current one. */
export const FIRE_SEED_MONTHS = 12;
/** Fewer months of income and expenses than this give no automatic spending. */
export const FIRE_MIN_SEED_MONTHS = 3;
/** The projection runs this many months. */
export const FIRE_HORIZON_MONTHS = 600;
/** The contribution an unreachable plan shows is the one that reaches the target in this many months. */
export const FIRE_UNREACHABLE_MONTHS = 240;
/** Amounts are kept to this many decimal places; each simulated month is rounded to {@link SIMULATION_PLACES}. */
const AMOUNT_PLACES = 8;
const SIMULATION_PLACES = 18;
const ZERO_RATE_EPSILON = 1e-9;
const NOT_REACHED_CEILING_PCT = 99.9;
const TYPE_MULTIPLIER: Record<FireTargetType, string> = { lean: '0.7', regular: '1', fat: '1.5' };
const MILESTONE_PCTS = [25, 50, 75, 100] as const;

/** `YYYY-MM` of the 12 complete months before the month of `today` (`YYYY-MM-DD`), oldest first. */
export function fireSeedMonths(today: string): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  const previous = `${month === 1 ? year - 1 : year}-${String(month === 1 ? 12 : month - 1).padStart(2, '0')}`;
  return monthsEndingAt(previous, FIRE_SEED_MONTHS);
}

/** The yearly real return as a fraction: `(1 + return) / (1 + inflation) - 1`, from percentages. */
export function realAnnualReturn(returnPct: number, inflationPct: number): number {
  return (1 + returnPct / 100) / (1 + inflationPct / 100) - 1;
}

/** A month's counted income and expense in the base currency, as decimal strings. */
export interface FireFlowMonth {
  /** `YYYY-MM` */
  month: string;
  income: string;
  expense: string;
}

export type FireStatus = 'no-data' | 'needs-spending' | 'ready' | 'reached' | 'unreachable';
export type FireWarning = 'contribution-clamped' | 'return-below-inflation';

export interface FireMilestoneDto {
  pct: 25 | 50 | 75 | 100;
  /** The share of the target, in the base currency. */
  amount: string;
  /** Months from today until the net worth reaches it; 0 when it has, `null` when not within the horizon. */
  hitMonth: number | null;
  /** `YYYY-MM` of that month; `null` when there is none, or when it was reached before today. */
  date: string | null;
  reached: boolean;
}

/** The FIRE plan of one user: what the widget shows. Amounts are decimal strings in the base currency. */
export interface FireDto {
  status: FireStatus;
  /** The assumptions in force, with defaults filled in. */
  assumptions: ResolvedFireAssumptions;
  /** Net worth today: the assets less the liabilities. */
  saved: string;
  /** The FIRE number of the chosen type; `null` until there is a spending to base it on. */
  target: string | null;
  /** A year of spending: the average monthly expense times 12; `null` when it cannot be derived. */
  annualSpending: string | null;
  /** The average monthly net, never below 0. */
  monthlyContribution: string;
  /** How many complete months of income and expenses the figures average. */
  monthsUsed: number;
  /** Saved over the target in percent: floored to 0.1, at most 99.9 until the target is reached. */
  progressPct: number | null;
  eta: { months: number; years: number; remainingMonths: number; date: string; age: number | null } | null;
  milestones: FireMilestoneDto[];
  nextMilestone: FireMilestoneDto | null;
  /** Set when the target is reached: what the net worth supports a month at the withdrawal rate. */
  reached: { monthlyIncome: string } | null;
  /** Set when the target is out of reach: the monthly saving that gets there in 240 months. */
  unreachable: { requiredMonthlyContribution: string } | null;
  warnings: FireWarning[];
}

/** The larger of a value and 0. */
const atLeastZero = (value: Big) => (value.lt(0) ? new Big(0) : value);

const fix = (value: Big) => value.round(AMOUNT_PLACES).toFixed();

/** `YYYY-MM-DD` shifted by whole months, as `YYYY-MM`, and the year and month it falls in. */
function addMonths(today: string, count: number) {
  const [year, month] = today.split('-').map(Number) as [number, number];
  const index = year * 12 + (month - 1) + count;
  const y = Math.floor(index / 12);
  const m = index % 12;
  return { year: y, monthIndex: m, label: `${y}-${String(m + 1).padStart(2, '0')}` };
}

/** The age at a month: its year and mid-month position less the birth year taken at mid-year, floored. */
function ageAt(birthYear: number, year: number, monthIndex: number): number {
  return Math.floor(year + (monthIndex + 0.5) / 12 - (birthYear + 0.5));
}

/**
 * The monthly saving that takes `assets` to `target` in `months` months at the monthly growth factor `growth`; never
 * below 0. A zero rate is a straight line.
 */
function requiredContribution(assets: Big, target: Big, growth: Big, months: number): Big {
  const rate = growth.minus(1);
  if (rate.abs().lt(ZERO_RATE_EPSILON)) return atLeastZero(target.minus(assets).div(months));
  const factor = growth.pow(months);
  return atLeastZero(target.minus(assets.times(factor)).times(rate).div(factor.minus(1)));
}

/**
 * The FIRE plan for net worth that is `assets` (the own funds of the accounts that are positive) and `liabilities`
 * (those below zero, as a positive number), with the statistics of the seed window in `months`. Pure: no I/O.
 *
 * The seed starts at the first month of the window with any income or expense, so a young account is not averaged
 * with empty months. Month by month for {@link FIRE_HORIZON_MONTHS} the assets grow at the real return and gain the
 * contribution while the liabilities stay as they are; a threshold is hit when assets less liabilities reach it.
 */
export function buildFirePlan(input: {
  assets: string;
  liabilities: string;
  months: readonly FireFlowMonth[];
  assumptions: ResolvedFireAssumptions;
  /** `YYYY-MM-DD` (UTC) */
  today: string;
}): FireDto {
  const { assumptions, today } = input;
  const assets = new Big(input.assets);
  const liabilities = new Big(input.liabilities);
  const saved = assets.minus(liabilities);

  const inWindow = new Set(fireSeedMonths(today));
  const ordered = input.months.filter((row) => inWindow.has(row.month)).sort((a, b) => a.month.localeCompare(b.month));
  const firstActive = ordered.findIndex((row) => new Big(row.income).gt(0) || new Big(row.expense).gt(0));
  const used = firstActive === -1 ? [] : ordered.slice(firstActive);
  const monthsUsed = used.length;

  const warnings: FireWarning[] = [];
  const real = realAnnualReturn(assumptions.expectedReturnPct, assumptions.inflationPct);
  if (real <= 0) warnings.push('return-below-inflation');

  let annualSpending: Big | null = null;
  let contribution = new Big(0);
  if (monthsUsed >= FIRE_MIN_SEED_MONTHS) {
    const expense = used.reduce((sum, row) => sum.plus(row.expense), new Big(0));
    const net = used.reduce((sum, row) => sum.plus(row.income).minus(row.expense), new Big(0));
    const spending = expense.times(12).div(monthsUsed);
    annualSpending = spending.gt(0) ? spending : null;
    const mean = net.div(monthsUsed);
    if (mean.lt(0)) warnings.push('contribution-clamped');
    else contribution = mean;
  }

  const empty = {
    assumptions,
    saved: fix(saved),
    target: null,
    annualSpending: annualSpending && fix(annualSpending),
    monthlyContribution: fix(contribution),
    monthsUsed,
    progressPct: null,
    eta: null,
    milestones: [],
    nextMilestone: null,
    reached: null,
    unreachable: null,
    warnings,
  } satisfies Omit<FireDto, 'status'>;

  if (assets.eq(0) && liabilities.eq(0) && monthsUsed === 0) return { status: 'no-data', ...empty };
  if (annualSpending === null) return { status: 'needs-spending', ...empty };

  const regular = annualSpending.div(new Big(assumptions.withdrawalRatePct).div(100));
  const target = regular.times(TYPE_MULTIPLIER[assumptions.targetType]);

  // The monthly growth factor is a number (big.js has no fractional powers) brought in at 15 significant digits.
  const growth = new Big(Math.pow(1 + real, 1 / 12).toPrecision(15));
  const thresholds = MILESTONE_PCTS.map((pct) => target.times(pct).div(100));
  const hitMonth: (number | null)[] = thresholds.map(() => null);
  let balance = assets;
  for (let month = 0; month <= FIRE_HORIZON_MONTHS; month++) {
    if (month > 0) balance = balance.times(growth).plus(contribution).round(SIMULATION_PLACES);
    const net = balance.minus(liabilities);
    thresholds.forEach((threshold, i) => {
      if (hitMonth[i] === null && net.gte(threshold)) hitMonth[i] = month;
    });
    if (hitMonth.at(-1) !== null || (balance.lte(0) && contribution.lte(0))) break;
  }

  const milestones: FireMilestoneDto[] = MILESTONE_PCTS.map((pct, i) => {
    const hit = hitMonth[i]!;
    return {
      pct,
      amount: fix(thresholds[i]!),
      hitMonth: hit,
      date: hit === null || hit === 0 ? null : addMonths(today, hit).label,
      reached: hit === 0,
    };
  });

  const targetHit = hitMonth.at(-1)!;
  const isReached = targetHit === 0;
  const ratio = atLeastZero(saved).div(target);
  const pct = ratio.times(1000).round(0, 0).div(10).toNumber();
  const eta =
    targetHit === null || isReached
      ? null
      : (() => {
          const at = addMonths(today, targetHit);
          return {
            months: targetHit,
            years: Math.floor(targetHit / 12),
            remainingMonths: targetHit % 12,
            date: at.label,
            age: assumptions.birthYear === null ? null : ageAt(assumptions.birthYear, at.year, at.monthIndex),
          };
        })();

  return {
    ...empty,
    status: isReached ? 'reached' : targetHit === null ? 'unreachable' : 'ready',
    target: fix(target),
    annualSpending: fix(annualSpending),
    progressPct: isReached ? pct : Math.min(NOT_REACHED_CEILING_PCT, pct),
    eta,
    milestones,
    nextMilestone: milestones.find((milestone) => !milestone.reached) ?? null,
    reached: isReached
      ? { monthlyIncome: fix(atLeastZero(saved).times(assumptions.withdrawalRatePct).div(100).div(12)) }
      : null,
    unreachable:
      !isReached && targetHit === null
        ? {
            requiredMonthlyContribution: fix(
              requiredContribution(assets, target.plus(liabilities), growth, FIRE_UNREACHABLE_MONTHS),
            ),
          }
        : null,
  };
}
