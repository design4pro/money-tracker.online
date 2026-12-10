// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import { ApiError } from '~/lib/api-client';

import {
  AUTOMATION_LIMITS,
  categoryPath,
  createAutomationBody,
  type AccountDto,
  type AutomationAction,
  type AutomationCondition,
  type AutomationPausedReason,
  type CategoryDto,
  type CreateAutomationBody,
  type PayeeDto,
  type TagDto,
  type TransactionAutomationDto,
} from '@mt/shared';

export type ConditionField = AutomationCondition['field'];
export type ActionType = AutomationAction['type'];

export const CONDITION_FIELDS: { value: ConditionField; label: string }[] = [
  { value: 'note', label: 'Note' },
  { value: 'payee', label: 'Payee' },
  { value: 'account', label: 'Account' },
  { value: 'amount', label: 'Amount' },
  { value: 'transactionType', label: 'Transaction type' },
  { value: 'dayOfMonth', label: 'Day of month' },
];

export const ACTION_TYPES: { value: ActionType; label: string }[] = [
  { value: 'set_category', label: 'Set category' },
  { value: 'add_tags', label: 'Add tags' },
  { value: 'set_payee', label: 'Set payee' },
  { value: 'set_note', label: 'Set note' },
  { value: 'exclude_from_stats', label: 'Exclude from statistics' },
];

/** One condition row of the editor, with every field kept as typed so switching the field loses nothing the user sees. */
export interface ConditionForm {
  /** Identifies the row in the list; never sent. */
  key: string;
  field: ConditionField;
  operator: string;
  /** Note keywords, one per line. */
  keywords: string;
  /** Payee or account ids. */
  ids: string[];
  min: string;
  max: string;
  currencyMode: 'transaction' | 'base' | 'specific';
  currencyCode: string;
  type: 'income' | 'expense';
  dayMin: string;
  dayMax: string;
}

export interface ActionForm {
  key: string;
  type: ActionType;
  categoryId: string;
  tagIds: string[];
  payeeId: string;
  noteMode: 'replace' | 'append' | 'prepend';
  noteValue: string;
}

export interface AutomationForm {
  name: string;
  match: 'all' | 'any';
  conditions: ConditionForm[];
  actions: ActionForm[];
}

let rowKeys = 0;
const nextKey = () => `row${++rowKeys}`;

const DEFAULT_OPERATOR: Record<ConditionField, string> = {
  note: 'contains_any',
  payee: 'in',
  account: 'in',
  amount: 'gte',
  transactionType: 'equals',
  dayOfMonth: 'between',
};

export function newCondition(field: ConditionField): ConditionForm {
  return {
    key: nextKey(),
    field,
    operator: DEFAULT_OPERATOR[field],
    keywords: '',
    ids: [],
    min: '',
    max: '',
    currencyMode: 'transaction',
    currencyCode: '',
    type: 'expense',
    dayMin: '',
    dayMax: '',
  };
}

/** The same row on another field: the operator and the values of the new field start fresh. */
export function setConditionField(condition: ConditionForm, field: ConditionField): ConditionForm {
  return { ...newCondition(field), key: condition.key };
}

export function newAction(type: ActionType): ActionForm {
  return { key: nextKey(), type, categoryId: '', tagIds: [], payeeId: '', noteMode: 'replace', noteValue: '' };
}

/** A new automation starts with one condition and one action, so the editor never opens empty. */
export function emptyAutomationForm(): AutomationForm {
  return { name: '', match: 'all', conditions: [newCondition('note')], actions: [newAction('set_category')] };
}

/** Keeps the ids the lookups still hold; without lookups every id stays. */
const present = (ids: string[], from?: { id: string }[]) =>
  from ? ids.filter((id) => from.some((item) => item.id === id)) : [...ids];

function conditionToForm(condition: AutomationCondition, lookups?: AutomationLookups): ConditionForm {
  const form = newCondition(condition.field);
  switch (condition.field) {
    case 'note':
      return { ...form, operator: condition.operator, keywords: condition.value.join('\n') };
    case 'payee':
      return { ...form, operator: condition.operator, ids: present(condition.value, lookups?.payees) };
    case 'account':
      return { ...form, operator: condition.operator, ids: present(condition.value, lookups?.accounts) };
    case 'amount':
      return {
        ...form,
        operator: condition.operator,
        min: condition.value.min ?? '',
        max: condition.value.max ?? '',
        currencyMode: condition.currency.mode,
        currencyCode: condition.currency.mode === 'specific' ? condition.currency.code : '',
      };
    case 'transactionType':
      return { ...form, type: condition.value };
    case 'dayOfMonth':
      return { ...form, dayMin: String(condition.value.min), dayMax: String(condition.value.max) };
  }
}

function actionToForm(action: AutomationAction, lookups?: AutomationLookups): ActionForm {
  const form = newAction(action.type);
  switch (action.type) {
    case 'set_category':
      return { ...form, categoryId: action.categoryId };
    case 'add_tags':
      return { ...form, tagIds: present(action.tagIds, lookups?.tags) };
    case 'set_payee':
      return { ...form, payeeId: present([action.payeeId], lookups?.payees)[0] ?? '' };
    case 'set_note':
      return { ...form, noteMode: action.mode, noteValue: action.value };
    case 'exclude_from_stats':
      return form;
  }
}

/** With `lookups`, ids of deleted records are dropped, so the editor never holds a selection it cannot show. */
export function automationToForm(
  automation: Pick<TransactionAutomationDto, 'name' | 'conditions' | 'actions'>,
  lookups?: AutomationLookups,
): AutomationForm {
  return {
    name: automation.name,
    match: automation.conditions.match,
    conditions: automation.conditions.items.map((c) => conditionToForm(c, lookups)),
    actions: automation.actions.map((a) => actionToForm(a, lookups)),
  };
}

const keywordsOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

function conditionToBody(c: ConditionForm): AutomationCondition {
  switch (c.field) {
    case 'note':
      return {
        field: 'note',
        operator: c.operator as 'contains_any',
        value: c.operator === 'is_empty' ? [] : keywordsOf(c.keywords),
      };
    case 'payee':
    case 'account':
      return { field: c.field, operator: c.operator as 'in', value: c.ids };
    case 'amount': {
      const min = c.min.trim();
      const max = c.max.trim();
      return {
        field: 'amount',
        operator: c.operator as 'gte',
        // Only the bounds the operator reads go out; a bound typed before the operator changed stays in the form.
        value: {
          ...(c.operator !== 'lte' && min !== '' && { min }),
          ...((c.operator === 'lte' || c.operator === 'between') && max !== '' && { max }),
        },
        currency:
          c.currencyMode === 'specific' ? { mode: 'specific', code: c.currencyCode.trim() } : { mode: c.currencyMode },
      };
    }
    case 'transactionType':
      return { field: 'transactionType', operator: 'equals', value: c.type };
    case 'dayOfMonth':
      return {
        field: 'dayOfMonth',
        operator: 'between',
        value: { min: Number(c.dayMin), max: Number(c.dayMax) },
      };
  }
}

function actionToBody(a: ActionForm): AutomationAction {
  switch (a.type) {
    case 'set_category':
      return { type: 'set_category', categoryId: a.categoryId };
    case 'add_tags':
      return { type: 'add_tags', tagIds: a.tagIds };
    case 'set_payee':
      return { type: 'set_payee', payeeId: a.payeeId };
    case 'set_note':
      return { type: 'set_note', mode: a.noteMode, value: a.noteValue };
    case 'exclude_from_stats':
      return { type: 'exclude_from_stats' };
  }
}

/** The request body for the form as it stands: the name and amounts as typed, not yet checked. */
export function formToBody(form: AutomationForm): Pick<CreateAutomationBody, 'name' | 'conditions' | 'actions'> {
  return {
    name: form.name.trim(),
    conditions: { match: form.match, items: form.conditions.map(conditionToBody) },
    actions: form.actions.map(actionToBody),
  };
}

/** What is wrong with the form, by place. Row errors are keyed by the row's index. */
export interface AutomationFormErrors {
  name?: string;
  /** About the list of conditions as a whole. */
  conditionsMessage?: string;
  actionsMessage?: string;
  conditions: Record<number, string>;
  actions: Record<number, string>;
  /** A problem the rows and fields above do not explain. */
  message?: string;
}

export type AutomationFormResult =
  | { ok: true; body: CreateAutomationBody }
  | { ok: false; errors: AutomationFormErrors };

const DECIMAL = /^-?\d{1,18}(\.\d{1,18})?$/;
const DAY = /^\d{1,2}$/;
const validDay = (text: string) => DAY.test(text.trim()) && Number(text) >= 1 && Number(text) <= 31;

/** The friendly text for a condition row the shared schema refused, from what the row holds. */
function conditionProblem(c: ConditionForm): string | null {
  switch (c.field) {
    case 'note': {
      if (c.operator === 'is_empty') return null;
      const words = keywordsOf(c.keywords);
      if (words.length === 0) return 'Enter at least one keyword.';
      if (words.length > AUTOMATION_LIMITS.maxKeywords) return `Use at most ${AUTOMATION_LIMITS.maxKeywords} keywords.`;
      if (words.some((word) => word.length > AUTOMATION_LIMITS.maxKeywordLength)) {
        return `A keyword can have at most ${AUTOMATION_LIMITS.maxKeywordLength} characters.`;
      }
      return null;
    }
    case 'payee':
    case 'account':
      if (c.ids.length === 0) return `Pick at least one ${c.field}.`;
      return c.ids.length > AUTOMATION_LIMITS.maxIds ? `Pick at most ${AUTOMATION_LIMITS.maxIds} ${c.field}s.` : null;
    case 'amount': {
      const bounds = [
        ...(c.operator !== 'lte' ? [c.min.trim()] : []),
        ...(c.operator === 'lte' || c.operator === 'between' ? [c.max.trim()] : []),
      ];
      if (bounds.some((bound) => bound === ''))
        return c.operator === 'between' ? 'Enter both amounts.' : 'Enter an amount.';
      if (bounds.some((bound) => !DECIMAL.test(bound))) return 'Enter an amount like 25 or 12.50.';
      if (bounds.some((bound) => bound.startsWith('-') && /[1-9]/.test(bound))) return 'An amount cannot be negative.';
      if (c.currencyMode === 'specific' && c.currencyCode.trim() === '') return 'Pick a currency.';
      return null;
    }
    case 'transactionType':
      return null;
    case 'dayOfMonth':
      return validDay(c.dayMin) && validDay(c.dayMax) ? null : 'Enter days from 1 to 31.';
  }
}

function actionProblem(a: ActionForm): string | null {
  switch (a.type) {
    case 'set_category':
      return a.categoryId === '' ? 'Pick a category.' : null;
    case 'add_tags':
      if (a.tagIds.length === 0) return 'Pick at least one tag.';
      return a.tagIds.length > AUTOMATION_LIMITS.maxTags ? `Pick at most ${AUTOMATION_LIMITS.maxTags} tags.` : null;
    case 'set_payee':
      return a.payeeId === '' ? 'Pick a payee.' : null;
    case 'set_note': {
      const value = a.noteValue.trim();
      if (value === '') return 'Enter the note text.';
      return value.length > AUTOMATION_LIMITS.maxNoteLength
        ? `Use at most ${AUTOMATION_LIMITS.maxNoteLength} characters.`
        : null;
    }
    case 'exclude_from_stats':
      return null;
  }
}

/**
 * Checks the form with the API's own schema, so the editor refuses what the API would. A valid form gives the body to
 * send (amounts in canonical form); an invalid one gives errors by row and never a body.
 */
export function validateAutomationForm(form: AutomationForm): AutomationFormResult {
  const parsed = createAutomationBody.safeParse(formToBody(form));
  if (parsed.success) return { ok: true, body: parsed.data };

  const errors: AutomationFormErrors = { conditions: {}, actions: {} };
  for (const issue of parsed.error.issues) {
    const [head, second, index] = issue.path;
    if (head === 'name') {
      errors.name =
        issue.code === 'too_big' ? `Use at most ${AUTOMATION_LIMITS.maxNameLength} characters.` : 'Enter a name.';
    } else if (head === 'conditions' && second === 'items' && typeof index === 'number') {
      const row = form.conditions[index];
      errors.conditions[index] ??= (row && conditionProblem(row)) ?? rowFallback(row, issue.message);
    } else if (head === 'conditions' && second === 'items') {
      errors.conditionsMessage =
        issue.code === 'too_small'
          ? 'Add at least one condition.'
          : issue.code === 'too_big'
            ? `Use at most ${AUTOMATION_LIMITS.maxConditions} conditions.`
            : 'Match the transaction type only once.';
    } else if (head === 'actions' && typeof second === 'number') {
      const row = form.actions[second];
      errors.actions[second] ??= (row && actionProblem(row)) ?? issue.message;
    } else if (head === 'actions') {
      errors.actionsMessage =
        issue.code === 'too_small'
          ? 'Add at least one action.'
          : issue.code === 'too_big'
            ? `Use at most ${AUTOMATION_LIMITS.maxActions} actions.`
            : 'Use each action once.';
    } else {
      errors.message = 'Check the fields and try again.';
    }
  }
  return { ok: false, errors };
}

/** A row the schema refused for a reason only the schema knows: the bounds of a range. */
function rowFallback(row: ConditionForm | undefined, message: string): string {
  if (row?.field === 'amount') return 'The lower amount is above the upper one.';
  if (row?.field === 'dayOfMonth') return 'The first day is after the last day.';
  return message;
}

/** What the descriptions look up names in. */
export interface AutomationLookups {
  categories: CategoryDto[];
  payees: PayeeDto[];
  tags: TagDto[];
  accounts: AccountDto[];
}

const DELETED = '(deleted)';

const quoted = (words: string[]) => words.map((word) => `"${word}"`).join(' or ');

function describeCondition(condition: AutomationCondition, lookups: AutomationLookups): string {
  const names = (ids: string[], from: { id: string; name: string }[]) =>
    ids.map((id) => from.find((item) => item.id === id)?.name ?? DELETED);
  switch (condition.field) {
    case 'note':
      switch (condition.operator) {
        case 'contains_any':
          return `Note contains ${quoted(condition.value)}`;
        case 'not_contains_any':
          return `Note does not contain ${quoted(condition.value)}`;
        case 'starts_with_any':
          return `Note starts with ${quoted(condition.value)}`;
        case 'ends_with_any':
          return `Note ends with ${quoted(condition.value)}`;
        case 'equals_any':
          return `Note is ${quoted(condition.value)}`;
        case 'is_empty':
          return 'Note is empty';
      }
    // The switches above return on every operator.
    // falls through
    case 'payee':
    case 'account': {
      const label = condition.field === 'payee' ? 'Payee' : 'Account';
      const list = names(condition.value as string[], condition.field === 'payee' ? lookups.payees : lookups.accounts);
      if (condition.operator === 'in') return `${label} is ${list.join(' or ')}`;
      return list.length === 1 ? `${label} is not ${list[0]}` : `${label} is none of ${list.join(', ')}`;
    }
    case 'amount': {
      const { min, max } = condition.value;
      const range =
        condition.operator === 'between'
          ? `between ${min} and ${max}`
          : condition.operator === 'gte'
            ? `at least ${min}`
            : condition.operator === 'lte'
              ? `at most ${max}`
              : `is ${min}`;
      const currency =
        condition.currency.mode === 'specific'
          ? ` ${condition.currency.code}`
          : condition.currency.mode === 'base'
            ? ' in the base currency'
            : '';
      return `Amount ${range}${currency}`;
    }
    case 'transactionType':
      return `Type is ${condition.value}`;
    case 'dayOfMonth':
      return condition.value.min === condition.value.max
        ? `Day of month ${condition.value.min}`
        : `Day of month ${condition.value.min} to ${condition.value.max}`;
  }
}

function describeAction(action: AutomationAction, lookups: AutomationLookups): string {
  switch (action.type) {
    case 'set_category':
      return `Category: ${
        lookups.categories.some((c) => c.id === action.categoryId)
          ? categoryPath(action.categoryId, lookups.categories)
          : DELETED
      }`;
    case 'add_tags':
      return `Tags: ${action.tagIds.map((id) => lookups.tags.find((t) => t.id === id)?.name ?? DELETED).join(', ')}`;
    case 'set_payee':
      return `Payee: ${lookups.payees.find((p) => p.id === action.payeeId)?.name ?? DELETED}`;
    case 'set_note':
      return `Note: ${action.mode === 'replace' ? 'set to' : action.mode} "${action.value}"`;
    case 'exclude_from_stats':
      return 'Exclude from statistics';
  }
}

/** One line for the list: the conditions, an arrow, the actions. `Note contains "fuel" → Category: Car`. */
export function describeAutomation(
  automation: Pick<TransactionAutomationDto, 'conditions' | 'actions'>,
  lookups: AutomationLookups,
): string {
  const join = automation.conditions.match === 'all' ? ' and ' : ' or ';
  return `${automation.conditions.items.map((item) => describeCondition(item, lookups)).join(join)} → ${automation.actions
    .map((action) => describeAction(action, lookups))
    .join('; ')}`;
}

/** Why a paused automation is off, as the list shows it. */
export function pausedMessage(reason: AutomationPausedReason): string {
  return `Its ${reason.refType} was deleted. Edit it to pick another.`;
}

export interface AutomationRefusal {
  message: string;
  /** The editor row a stale reference names. */
  row?: { kind: 'condition' | 'action'; index: number };
}

const STALE_PATH = /^(conditions\.items|actions)\[(\d+)\]$/;

/** The message for a refused automation call, and the editor row it is about when the API names one. */
export function automationRefusal(error: unknown): AutomationRefusal {
  if (error instanceof ApiError) {
    if (error.status === 422 && error.code === 'automation_limit') {
      return {
        message: `You have ${AUTOMATION_LIMITS.maxAutomations} automations, the most there can be. Delete one to add another.`,
      };
    }
    if (error.status === 409 && error.code === 'reorder_stale') {
      return { message: 'The list changed elsewhere. It is up to date now; try again.' };
    }
    if (error.status === 422 && error.code === 'stale_reference') {
      const path = (error.body as { path?: unknown } | undefined)?.path;
      const match = typeof path === 'string' ? STALE_PATH.exec(path) : null;
      if (match) {
        return {
          message: 'Something this row names was deleted. Pick it again.',
          row: { kind: match[1] === 'actions' ? 'action' : 'condition', index: Number(match[2]) },
        };
      }
      return { message: 'Something this automation names was deleted. Edit it to pick another.' };
    }
  }
  return { message: error instanceof Error ? error.message : 'Something went wrong. Try again.' };
}

/** The ids with `id` one place earlier (`-1`) or later (`1`); unchanged at either end. */
export function moveAutomation(ids: string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= ids.length) return ids;
  const moved = [...ids];
  [moved[from], moved[to]] = [moved[to]!, moved[from]!];
  return moved;
}
