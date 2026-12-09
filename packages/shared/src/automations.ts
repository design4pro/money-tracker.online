// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';
import { z } from 'zod';

export const AUTOMATION_LIMITS = {
  /** Automations per user. */
  maxAutomations: 100,
  maxConditions: 10,
  maxKeywords: 20,
  maxKeywordLength: 64,
  /** Payees or accounts in one condition. */
  maxIds: 20,
  maxActions: 5,
  /** Tags one `add_tags` action names, and tags a transaction can hold. */
  maxTags: 20,
  maxNoteLength: 200,
  maxNameLength: 120,
  /** The note limit of a transaction; an automation never writes past it. */
  maxTransactionNoteLength: 2048,
} as const;

export const AUTOMATION_TEXT_OPERATORS = [
  'contains_any',
  'not_contains_any',
  'starts_with_any',
  'ends_with_any',
  'equals_any',
  'is_empty',
] as const;
export const AUTOMATION_AMOUNT_OPERATORS = ['gte', 'lte', 'between', 'equals'] as const;
export const AUTOMATION_LIST_OPERATORS = ['in', 'not_in'] as const;
export const AUTOMATION_NOTE_MODES = ['replace', 'append', 'prepend'] as const;
export const AUTOMATION_REF_TYPES = ['category', 'tag', 'payee', 'account'] as const;

/** The same bounds as the API's `moneyString` (DECIMAL(36,18)); shared cannot import `@mt/db`, where that lives. */
const DECIMAL = /^-?\d{1,18}(\.\d{1,18})?$/;

/** A bound of an amount condition: a non-negative decimal string, kept in canonical form ("10.50" is "10.5"). */
const amountBound = z
  .string()
  .regex(DECIMAL, 'must be a decimal string with at most 18 integer and 18 fractional digits')
  .refine((value) => !DECIMAL.test(value) || new Big(value).gte(0), { message: 'must not be negative' })
  .transform((value) => new Big(value).toFixed());

const id = z.string().min(1);
const ids = z.array(id).min(1).max(AUTOMATION_LIMITS.maxIds);

const keyword = z.string().trim().min(1).max(AUTOMATION_LIMITS.maxKeywordLength);

const noteCondition = z
  .strictObject({
    field: z.literal('note'),
    operator: z.enum(AUTOMATION_TEXT_OPERATORS),
    value: z.array(keyword).max(AUTOMATION_LIMITS.maxKeywords),
  })
  .superRefine((condition, ctx) => {
    const none = condition.operator === 'is_empty';
    if (none !== (condition.value.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: none ? 'is_empty takes no keywords' : 'needs at least one keyword',
      });
    }
  });

const listCondition = <F extends 'payee' | 'account'>(field: F) =>
  z.strictObject({ field: z.literal(field), operator: z.enum(AUTOMATION_LIST_OPERATORS), value: ids });

const amountCurrency = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('transaction') }),
  z.strictObject({ mode: z.literal('base') }),
  z.strictObject({ mode: z.literal('specific'), code: z.string().min(1).max(10) }),
]);

const amountCondition = z
  .strictObject({
    field: z.literal('amount'),
    operator: z.enum(AUTOMATION_AMOUNT_OPERATORS),
    value: z.strictObject({ min: amountBound.optional(), max: amountBound.optional() }),
    currency: amountCurrency,
  })
  .superRefine(({ operator, value }, ctx) => {
    const { min, max } = value;
    const wantsMin = operator !== 'lte';
    const wantsMax = operator === 'lte' || operator === 'between';
    const problem =
      (min !== undefined) !== wantsMin || (max !== undefined) !== wantsMax
        ? `${operator} reads ${[wantsMin && 'min', wantsMax && 'max'].filter(Boolean).join(' and ')} only`
        : min !== undefined && max !== undefined && new Big(min).gt(max)
          ? 'min must not exceed max'
          : undefined;
    if (problem) ctx.addIssue({ code: 'custom', path: ['value'], message: problem });
  });

const day = z.number().int().min(1).max(31);

const dayOfMonthCondition = z
  .strictObject({
    field: z.literal('dayOfMonth'),
    operator: z.literal('between'),
    value: z.strictObject({ min: day, max: day }),
  })
  .refine(({ value }) => value.min <= value.max, { path: ['value'], message: 'min must not exceed max' });

const transactionTypeCondition = z.strictObject({
  field: z.literal('transactionType'),
  operator: z.literal('equals'),
  value: z.enum(['income', 'expense']),
});

export const automationConditionSchema = z.discriminatedUnion('field', [
  noteCondition,
  listCondition('payee'),
  listCondition('account'),
  amountCondition,
  transactionTypeCondition,
  dayOfMonthCondition,
]);

export const automationConditionsSchema = z
  .strictObject({
    match: z.enum(['all', 'any']),
    items: z.array(automationConditionSchema).min(1).max(AUTOMATION_LIMITS.maxConditions),
  })
  .refine(({ items }) => items.filter((item) => item.field === 'transactionType').length <= 1, {
    path: ['items'],
    message: 'a transaction type can be matched once',
  });

const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('set_category'), categoryId: id }),
  z.strictObject({
    type: z.literal('add_tags'),
    tagIds: z.array(id).min(1).max(AUTOMATION_LIMITS.maxTags),
  }),
  z.strictObject({ type: z.literal('set_payee'), payeeId: id }),
  z.strictObject({
    type: z.literal('set_note'),
    mode: z.enum(AUTOMATION_NOTE_MODES),
    value: z.string().trim().min(1).max(AUTOMATION_LIMITS.maxNoteLength),
  }),
  z.strictObject({ type: z.literal('exclude_from_stats') }),
]);

export const automationActionsSchema = z
  .array(actionSchema)
  .min(1)
  .max(AUTOMATION_LIMITS.maxActions)
  .refine((actions) => new Set(actions.map((action) => action.type)).size === actions.length, {
    message: 'each action can be used once',
  });

const name = z.string().trim().min(1).max(AUTOMATION_LIMITS.maxNameLength);

export const createAutomationBody = z.strictObject({
  name,
  isEnabled: z.boolean().default(true),
  conditions: automationConditionsSchema,
  actions: automationActionsSchema,
});

/** Every part is optional; at least one must be present. */
export const updateAutomationBody = z
  .strictObject({
    name,
    isEnabled: z.boolean(),
    conditions: automationConditionsSchema,
    actions: automationActionsSchema,
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: 'nothing to update' });

/** The user's whole list, in the new order. */
export const reorderAutomationsBody = z.strictObject({
  ids: z
    .array(id)
    .max(AUTOMATION_LIMITS.maxAutomations)
    .refine((list) => new Set(list).size === list.length, { message: 'ids must be unique' }),
});

export type AutomationCondition = z.infer<typeof automationConditionSchema>;
export type AutomationConditions = z.infer<typeof automationConditionsSchema>;
export type AutomationAction = z.infer<typeof actionSchema>;
export type AutomationAmountCurrency = z.infer<typeof amountCurrency>;
export type AutomationRefType = (typeof AUTOMATION_REF_TYPES)[number];
export type CreateAutomationBody = z.infer<typeof createAutomationBody>;
export type UpdateAutomationBody = z.infer<typeof updateAutomationBody>;

/** Why an automation is off: something it names was deleted. */
export interface AutomationPausedReason {
  kind: 'missing_reference';
  refType: AutomationRefType;
  refId: string;
  /** The name the deleted record had; empty when the automation noticed the loss itself. */
  label: string;
  /** ISO 8601. */
  at: string;
}

/**
 * A rule for new transactions: when one matches the conditions, the actions change it. Automations run in `position`
 * order and the first that changes the row wins.
 */
export interface TransactionAutomationDto {
  id: string;
  name: string;
  isEnabled: boolean;
  position: number;
  conditions: AutomationConditions;
  actions: AutomationAction[];
  matchCount: number;
  lastMatchedAt: string | null;
  pausedReason: AutomationPausedReason | null;
  createdAt: string;
  updatedAt: string;
}
