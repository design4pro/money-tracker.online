// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import {
  AUTOMATION_LIMITS,
  type AutomationAction,
  type AutomationCondition,
  type AutomationConditions,
  type AutomationRefType,
} from '@mt/shared';

import type { TransactionType } from './amounts';

/** The fields of a new transaction that conditions read and actions change. Amounts are unsigned decimal strings. */
export interface AutomationRow {
  accountId: string;
  /** The currency of the account. */
  currencyCode: string;
  type: TransactionType;
  amount: string;
  /** The amount in the base currency. */
  refAmount: string;
  time: Date;
  categoryId: string | null;
  payeeId: string | null;
  tagIds: readonly string[];
  note: string | null;
  excludeFromStats: boolean;
}

/** An enabled automation whose stored body passed the schema. */
export interface AutomationRule {
  id: string;
  position: number;
  conditions: AutomationConditions;
  actions: readonly AutomationAction[];
}

/** The ids, among those the automations name, that still exist for the user. */
export interface ExistingRefs {
  categories: ReadonlySet<string>;
  tags: ReadonlySet<string>;
  payees: ReadonlySet<string>;
  accounts: ReadonlySet<string>;
}

export interface AutomationPause {
  automationId: string;
  refType: AutomationRefType;
  refId: string;
}

export interface AutomationRun {
  /** The row after the automation that fired; the given row when none did. */
  row: AutomationRow;
  firedId: string | null;
  /** Automations that matched but name something that no longer exists: to be paused, and skipped by this run. */
  pauses: AutomationPause[];
}

const lower = (text: string) => text.trim().toLowerCase();

function matchText(operator: string, haystack: string, keywords: readonly string[]): boolean {
  if (operator === 'is_empty') return haystack.trim() === '';
  const text = haystack.toLowerCase();
  const needles = keywords.map(lower).filter(Boolean);
  switch (operator) {
    case 'contains_any':
      return needles.some((needle) => text.includes(needle));
    case 'not_contains_any':
      return !needles.some((needle) => text.includes(needle));
    case 'starts_with_any':
      return needles.some((needle) => text.startsWith(needle));
    case 'ends_with_any':
      return needles.some((needle) => text.endsWith(needle));
    default:
      return needles.some((needle) => text === needle);
  }
}

const matchId = (operator: 'in' | 'not_in', value: string | null, ids: readonly string[]) =>
  (value !== null && ids.includes(value)) === (operator === 'in');

function matchAmount(condition: AutomationCondition & { field: 'amount' }, row: AutomationRow): boolean {
  const { currency, operator, value } = condition;
  const amount =
    currency.mode === 'transaction'
      ? row.amount
      : currency.mode === 'base'
        ? row.refAmount
        : currency.code === row.currencyCode
          ? row.amount
          : null;
  if (amount === null) return false;
  const actual = new Big(amount);
  const { min, max } = value;
  switch (operator) {
    case 'gte':
      return min !== undefined && actual.gte(min);
    case 'lte':
      return max !== undefined && actual.lte(max);
    case 'between':
      return min !== undefined && max !== undefined && actual.gte(min) && actual.lte(max);
    case 'equals':
      return min !== undefined && actual.eq(min);
  }
}

function matches(condition: AutomationCondition, row: AutomationRow): boolean {
  switch (condition.field) {
    case 'note':
      return matchText(condition.operator, row.note ?? '', condition.value);
    case 'payee':
      return matchId(condition.operator, row.payeeId, condition.value);
    case 'account':
      return matchId(condition.operator, row.accountId, condition.value);
    case 'amount':
      return matchAmount(condition, row);
    case 'transactionType':
      return row.type === condition.value;
    case 'dayOfMonth': {
      const day = row.time.getUTCDate();
      return day >= condition.value.min && day <= condition.value.max;
    }
  }
}

/** `all` stops at the first false item and `any` at the first true one. */
const conditionsHold = ({ match, items }: AutomationConditions, row: AutomationRow) =>
  match === 'all' ? items.every((item) => matches(item, row)) : items.some((item) => matches(item, row));

function mergedNote(current: string, mode: 'replace' | 'append' | 'prepend', value: string): string {
  const text = mode === 'replace' ? value : mode === 'append' ? `${current} ${value}` : `${value} ${current}`;
  return text.trim().slice(0, AUTOMATION_LIMITS.maxTransactionNoteLength);
}

/** The row after one action, or `undefined` when the action has nothing to do on it. */
function applyAction(action: AutomationAction, row: AutomationRow): AutomationRow | undefined {
  switch (action.type) {
    case 'set_category':
      return row.categoryId === null ? { ...row, categoryId: action.categoryId } : undefined;
    case 'set_payee':
      return { ...row, payeeId: action.payeeId };
    case 'add_tags': {
      const tagIds = [...new Set([...row.tagIds, ...action.tagIds])];
      return tagIds.length > AUTOMATION_LIMITS.maxTags ? undefined : { ...row, tagIds };
    }
    case 'set_note':
      return { ...row, note: mergedNote(row.note ?? '', action.mode, action.value) };
    case 'exclude_from_stats':
      return row.excludeFromStats ? undefined : { ...row, excludeFromStats: true };
  }
}

/** The first condition or action id that is not in `exists`, conditions first. */
function missingRef(rule: AutomationRule, exists: ExistingRefs): Omit<AutomationPause, 'automationId'> | undefined {
  const refs: { refType: AutomationRefType; ids: readonly string[] }[] = [];
  for (const item of rule.conditions.items) {
    if (item.field === 'payee') refs.push({ refType: 'payee', ids: item.value });
    if (item.field === 'account') refs.push({ refType: 'account', ids: item.value });
  }
  for (const action of rule.actions) {
    if (action.type === 'set_category') refs.push({ refType: 'category', ids: [action.categoryId] });
    if (action.type === 'add_tags') refs.push({ refType: 'tag', ids: action.tagIds });
    if (action.type === 'set_payee') refs.push({ refType: 'payee', ids: [action.payeeId] });
  }
  const known = { category: exists.categories, tag: exists.tags, payee: exists.payees, account: exists.accounts };
  for (const { refType, ids } of refs) {
    const refId = ids.find((id) => !known[refType].has(id));
    if (refId !== undefined) return { refType, refId };
  }
  return undefined;
}

/**
 * Runs the automations, in `position` then `id` order, against one new transaction. The first one that matches and
 * changes the row wins and stops the run; a match whose every action was skipped falls through. A match that names
 * something that no longer exists is not applied and is reported in `pauses`, so it cannot starve the ones below it.
 * Pure: it reads and writes nothing, and the given row is not changed.
 */
export function runAutomations(
  row: AutomationRow,
  automations: readonly AutomationRule[],
  exists: ExistingRefs,
): AutomationRun {
  const pauses: AutomationPause[] = [];
  const ordered = [...automations].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const rule of ordered) {
    if (!conditionsHold(rule.conditions, row)) continue;
    const missing = missingRef(rule, exists);
    if (missing) {
      pauses.push({ automationId: rule.id, ...missing });
      continue;
    }
    let next = row;
    let applied = false;
    for (const action of rule.actions) {
      const changed = applyAction(action, next);
      if (changed) {
        next = changed;
        applied = true;
      }
    }
    if (applied) return { row: next, firedId: rule.id, pauses };
  }
  return { row, firedId: null, pauses };
}
