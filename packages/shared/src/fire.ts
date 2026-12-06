// Formulas follow MoneyMatter's FIRE planner (AGPL-3.0, see NOTICE.md).
import { z } from 'zod';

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
