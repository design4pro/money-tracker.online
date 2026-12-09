// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Textarea } from '~/components/ui/textarea';
import { apiSend } from '~/lib/api-client';
import {
  ACTION_TYPES,
  automationRefusal,
  automationToForm,
  CONDITION_FIELDS,
  emptyAutomationForm,
  newAction,
  newCondition,
  setConditionField,
  validateAutomationForm,
  type ActionForm,
  type AutomationForm,
  type AutomationFormErrors,
  type AutomationLookups,
  type ConditionForm,
} from '~/lib/transaction-automations';

import { AUTOMATION_LIMITS, categoryPath, type TransactionAutomationDto } from '@mt/shared';

interface DialogProps {
  open: boolean;
  /** The automation to edit; `null` for a new one. */
  automation: TransactionAutomationDto | null;
  lookups: AutomationLookups;
  onClose: () => void;
  /** Called after the automation is saved, before the dialog closes. */
  onSaved: () => void | Promise<void>;
}

const NOTE_OPERATORS = [
  { value: 'contains_any', label: 'Contains any of' },
  { value: 'not_contains_any', label: 'Contains none of' },
  { value: 'starts_with_any', label: 'Starts with any of' },
  { value: 'ends_with_any', label: 'Ends with any of' },
  { value: 'equals_any', label: 'Is any of' },
  { value: 'is_empty', label: 'Is empty' },
];
const LIST_OPERATORS = [
  { value: 'in', label: 'Is any of' },
  { value: 'not_in', label: 'Is none of' },
];
const AMOUNT_OPERATORS = [
  { value: 'gte', label: 'At least' },
  { value: 'lte', label: 'At most' },
  { value: 'between', label: 'Between' },
  { value: 'equals', label: 'Equals' },
];

/** Creates or edits one automation: a name, how the conditions combine, the conditions and the actions. */
export function AutomationDialog({ open, automation, lookups, onClose, onSaved }: DialogProps) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      wide
      anchor="top"
      title={automation ? 'Edit automation' : 'New automation'}
      description="When a new transaction matches the conditions, the actions change it. The first automation that changes it wins."
    >
      <AutomationEditor
        key={automation?.id ?? 'new'}
        automation={automation}
        lookups={lookups}
        onClose={onClose}
        onSaved={onSaved}
      />
    </FormDialog>
  );
}

function AutomationEditor({ automation, lookups, onClose, onSaved }: Omit<DialogProps, 'open'>) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<AutomationForm>(() =>
    automation ? automationToForm(automation, lookups) : emptyAutomationForm(),
  );
  const [errors, setErrors] = useState<AutomationFormErrors | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // After a refused save, focus goes to the first field that is marked.
  useEffect(() => {
    if (errors)
      formRef.current
        ?.querySelector<HTMLElement>(
          '[aria-invalid="true"], [data-invalid="true"] :is(select, input, textarea, button[role="checkbox"])',
        )
        ?.focus();
  }, [errors]);

  const patchCondition = (index: number, patch: Partial<ConditionForm>) =>
    setForm((f) => ({ ...f, conditions: f.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));
  const patchAction = (index: number, patch: Partial<ActionForm>) =>
    setForm((f) => ({ ...f, actions: f.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) }));
  const clearRowError = (kind: 'conditions' | 'actions', index: number) =>
    setErrors((e) => (e?.[kind][index] ? { ...e, [kind]: { ...e[kind], [index]: undefined } } : e));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError(null);
    const result = validateAutomationForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors(null);
    setPending(true);
    try {
      if (automation) {
        // Saving a paused automation fixes it, so it is turned on again; the API checks that the ids exist.
        const { name, conditions, actions } = result.body;
        await apiSend('PATCH', `/api/transaction-automations/${automation.id}`, {
          name,
          conditions,
          actions,
          ...(automation.pausedReason && { isEnabled: true }),
        });
      } else {
        await apiSend('POST', '/api/transaction-automations', result.body);
      }
      await onSaved();
      onClose();
    } catch (e) {
      const refusal = automationRefusal(e);
      if (refusal.row) {
        const kind = refusal.row.kind === 'condition' ? 'conditions' : 'actions';
        setErrors({ conditions: {}, actions: {}, [kind]: { [refusal.row.index]: refusal.message } });
      } else {
        setServerError(refusal.message);
      }
    } finally {
      setPending(false);
    }
  }

  const usedActions = new Set(form.actions.map((a) => a.type));
  const freeAction = ACTION_TYPES.find((type) => !usedActions.has(type.value));
  const hasType = form.conditions.some((c) => c.field === 'transactionType');

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="grid gap-5">
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input
          id={`${id}-name`}
          value={form.name}
          maxLength={AUTOMATION_LIMITS.maxNameLength}
          autoComplete="off"
          aria-invalid={errors?.name ? true : undefined}
          aria-describedby={errors?.name ? `${id}-name-error` : undefined}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
        <FieldError id={`${id}-name-error`}>{errors?.name}</FieldError>
      </Field>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Conditions</legend>
        <Field>
          <FieldLabel htmlFor={`${id}-match`}>Match</FieldLabel>
          <NativeSelect
            id={`${id}-match`}
            value={form.match}
            onChange={(event) => setForm({ ...form, match: event.target.value as 'all' | 'any' })}
          >
            <NativeSelectOption value="all">All of the conditions</NativeSelectOption>
            <NativeSelectOption value="any">Any of the conditions</NativeSelectOption>
          </NativeSelect>
        </Field>
        {form.conditions.map((condition, index) => (
          <Row
            key={condition.key}
            label={`Condition ${index + 1}`}
            error={errors?.conditions[index]}
            onRemove={() => setForm({ ...form, conditions: form.conditions.filter((_, i) => i !== index) })}
          >
            <ConditionFields
              condition={condition}
              index={index}
              lookups={lookups}
              typeTaken={hasType && condition.field !== 'transactionType'}
              onChange={(patch) => {
                clearRowError('conditions', index);
                patchCondition(index, patch);
              }}
              onField={(field) => {
                clearRowError('conditions', index);
                setForm((f) => ({
                  ...f,
                  conditions: f.conditions.map((c, i) => (i === index ? setConditionField(c, field) : c)),
                }));
              }}
            />
          </Row>
        ))}
        <FieldError>{errors?.conditionsMessage}</FieldError>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={form.conditions.length >= AUTOMATION_LIMITS.maxConditions}
            onClick={() => setForm({ ...form, conditions: [...form.conditions, newCondition('note')] })}
          >
            <Plus aria-hidden="true" />
            Add condition
          </Button>
        </div>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Actions</legend>
        {form.actions.map((action, index) => (
          <Row
            key={action.key}
            label={`Action ${index + 1}`}
            error={errors?.actions[index]}
            onRemove={() => setForm({ ...form, actions: form.actions.filter((_, i) => i !== index) })}
          >
            <ActionFields
              action={action}
              index={index}
              lookups={lookups}
              used={usedActions}
              onChange={(patch) => {
                clearRowError('actions', index);
                patchAction(index, patch);
              }}
              onType={(type) => {
                clearRowError('actions', index);
                setForm((f) => ({
                  ...f,
                  actions: f.actions.map((a, i) => (i === index ? { ...newAction(type), key: a.key } : a)),
                }));
              }}
            />
          </Row>
        ))}
        <FieldError>{errors?.actionsMessage}</FieldError>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!freeAction}
            onClick={() => freeAction && setForm({ ...form, actions: [...form.actions, newAction(freeAction.value)] })}
          >
            <Plus aria-hidden="true" />
            Add action
          </Button>
        </div>
      </fieldset>

      <FormError message={serverError ?? errors?.message ?? null} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {automation ? 'Save changes' : 'Create automation'}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** One condition or action: its controls, a remove button and the problem with it. */
function Row({
  label,
  error,
  onRemove,
  children,
}: {
  label: string;
  error: string | undefined;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="grid gap-2 rounded-md border p-3"
      role="group"
      aria-label={label}
      data-invalid={error ? 'true' : undefined}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">{children}</div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${label.toLowerCase()}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <FieldError>{error}</FieldError>
    </div>
  );
}

function Options({ items }: { items: { value: string; label: string }[] }) {
  return items.map((item) => (
    <NativeSelectOption key={item.value} value={item.value}>
      {item.label}
    </NativeSelectOption>
  ));
}

/** A scrolling list of checkboxes for picking several of the user's own records. */
function CheckList({
  legend,
  items,
  selected,
  empty,
  onChange,
}: {
  legend: string;
  items: { id: string; name: string }[];
  selected: string[];
  empty: string;
  onChange: (ids: string[]) => void;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground sm:col-span-2">{empty}</p>;
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1 text-sm text-muted-foreground">{legend}</legend>
      <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
        {items.map((item) => (
          <label key={item.id} className="flex min-h-6 items-center gap-2 text-sm pointer-coarse:min-h-11">
            <Checkbox
              checked={selected.includes(item.id)}
              onCheckedChange={(checked) =>
                onChange(checked === true ? [...selected, item.id] : selected.filter((id) => id !== item.id))
              }
            />
            <span className="truncate">{item.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ConditionFields({
  condition: c,
  index,
  lookups,
  typeTaken,
  onChange,
  onField,
}: {
  condition: ConditionForm;
  index: number;
  lookups: AutomationLookups;
  /** Another row already matches the transaction type, which can be matched once. */
  typeTaken: boolean;
  onChange: (patch: Partial<ConditionForm>) => void;
  onField: (field: ConditionForm['field']) => void;
}) {
  const label = `Condition ${index + 1}`;
  const rowId = useId();
  const currencies = [...new Set(lookups.accounts.map((a) => a.currencyCode))].sort();
  const bounds =
    c.operator === 'between'
      ? ([
          ['min', 'From'],
          ['max', 'To'],
        ] as const)
      : c.operator === 'lte'
        ? ([['max', 'Amount']] as const)
        : ([['min', 'Amount']] as const);
  return (
    <>
      <NativeSelect
        aria-label={`${label} field`}
        value={c.field}
        onChange={(e) => onField(e.target.value as ConditionForm['field'])}
      >
        {CONDITION_FIELDS.map((field) => (
          <NativeSelectOption
            key={field.value}
            value={field.value}
            disabled={field.value === 'transactionType' && typeTaken}
          >
            {field.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>

      {c.field === 'note' && (
        <>
          <NativeSelect
            aria-label={`${label} operator`}
            value={c.operator}
            onChange={(e) => onChange({ operator: e.target.value })}
          >
            <Options items={NOTE_OPERATORS} />
          </NativeSelect>
          {c.operator !== 'is_empty' && (
            <div className="grid gap-1 sm:col-span-2">
              <label htmlFor={`${rowId}-keywords`} className="text-sm text-muted-foreground">
                Keywords, one per line
              </label>
              <Textarea
                id={`${rowId}-keywords`}
                rows={2}
                value={c.keywords}
                onChange={(e) => onChange({ keywords: e.target.value })}
              />
            </div>
          )}
        </>
      )}

      {(c.field === 'payee' || c.field === 'account') && (
        <>
          <NativeSelect
            aria-label={`${label} operator`}
            value={c.operator}
            onChange={(e) => onChange({ operator: e.target.value })}
          >
            <Options items={LIST_OPERATORS} />
          </NativeSelect>
          <CheckList
            legend={c.field === 'payee' ? 'Payees' : 'Accounts'}
            items={c.field === 'payee' ? lookups.payees : lookups.accounts}
            selected={c.ids}
            empty={c.field === 'payee' ? 'No payees yet.' : 'No accounts yet.'}
            onChange={(ids) => onChange({ ids })}
          />
        </>
      )}

      {c.field === 'amount' && (
        <>
          <NativeSelect
            aria-label={`${label} operator`}
            value={c.operator}
            onChange={(e) => onChange({ operator: e.target.value })}
          >
            <Options items={AMOUNT_OPERATORS} />
          </NativeSelect>
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
            {bounds.map(([key, text]) => (
              <div key={key} className="grid gap-1">
                <label htmlFor={`${rowId}-${key}`} className="text-sm text-muted-foreground">
                  {text}
                </label>
                <Input
                  id={`${rowId}-${key}`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={c[key]}
                  onChange={(e) => onChange({ [key]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <NativeSelect
            aria-label={`${label} currency`}
            value={c.currencyMode}
            onChange={(e) => onChange({ currencyMode: e.target.value as ConditionForm['currencyMode'] })}
          >
            <NativeSelectOption value="transaction">In the transaction currency</NativeSelectOption>
            <NativeSelectOption value="base">In the base currency</NativeSelectOption>
            <NativeSelectOption value="specific">In a currency</NativeSelectOption>
          </NativeSelect>
          {c.currencyMode === 'specific' && (
            <NativeSelect
              aria-label={`${label} currency code`}
              value={c.currencyCode}
              onChange={(e) => onChange({ currencyCode: e.target.value })}
            >
              <NativeSelectOption value="">Pick a currency</NativeSelectOption>
              {[...new Set([...currencies, ...(c.currencyCode ? [c.currencyCode] : [])])].sort().map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </>
      )}

      {c.field === 'transactionType' && (
        <NativeSelect
          aria-label={`${label} type`}
          value={c.type}
          onChange={(e) => onChange({ type: e.target.value as 'income' | 'expense' })}
        >
          <NativeSelectOption value="expense">Is an expense</NativeSelectOption>
          <NativeSelectOption value="income">Is income</NativeSelectOption>
        </NativeSelect>
      )}

      {c.field === 'dayOfMonth' && (
        <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
          {(
            [
              ['dayMin', 'From day'],
              ['dayMax', 'To day'],
            ] as const
          ).map(([key, text]) => (
            <div key={key} className="grid gap-1">
              <label htmlFor={`${rowId}-${key}`} className="text-sm text-muted-foreground">
                {text}
              </label>
              <Input
                id={`${rowId}-${key}`}
                type="number"
                min={1}
                max={31}
                inputMode="numeric"
                value={c[key]}
                onChange={(e) => onChange({ [key]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ActionFields({
  action: a,
  index,
  lookups,
  used,
  onChange,
  onType,
}: {
  action: ActionForm;
  index: number;
  lookups: AutomationLookups;
  used: Set<ActionForm['type']>;
  onChange: (patch: Partial<ActionForm>) => void;
  onType: (type: ActionForm['type']) => void;
}) {
  const label = `Action ${index + 1}`;
  const rowId = useId();
  // Archived categories are not offered, but the one the automation already names stays.
  const categories = lookups.categories.filter((c) => c.type === 'custom' && (!c.archived || c.id === a.categoryId));
  return (
    <>
      <NativeSelect
        aria-label={`${label} type`}
        value={a.type}
        onChange={(e) => onType(e.target.value as ActionForm['type'])}
      >
        {ACTION_TYPES.map((type) => (
          <NativeSelectOption
            key={type.value}
            value={type.value}
            disabled={type.value !== a.type && used.has(type.value)}
          >
            {type.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>

      {a.type === 'set_category' && (
        <NativeSelect
          aria-label={`${label} category`}
          value={a.categoryId}
          onChange={(e) => onChange({ categoryId: e.target.value })}
        >
          <NativeSelectOption value="">Pick a category</NativeSelectOption>
          {categories.map((category) => (
            <NativeSelectOption key={category.id} value={category.id}>
              {categoryPath(category.id, lookups.categories)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}

      {a.type === 'set_payee' && (
        <NativeSelect
          aria-label={`${label} payee`}
          value={a.payeeId}
          onChange={(e) => onChange({ payeeId: e.target.value })}
        >
          <NativeSelectOption value="">Pick a payee</NativeSelectOption>
          {lookups.payees.map((payee) => (
            <NativeSelectOption key={payee.id} value={payee.id}>
              {payee.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}

      {a.type === 'add_tags' && (
        <CheckList
          legend="Tags"
          items={lookups.tags}
          selected={a.tagIds}
          empty="No tags yet."
          onChange={(tagIds) => onChange({ tagIds })}
        />
      )}

      {a.type === 'set_note' && (
        <>
          <NativeSelect
            aria-label={`${label} note mode`}
            value={a.noteMode}
            onChange={(e) => onChange({ noteMode: e.target.value as ActionForm['noteMode'] })}
          >
            <NativeSelectOption value="replace">Replace the note</NativeSelectOption>
            <NativeSelectOption value="append">Add after the note</NativeSelectOption>
            <NativeSelectOption value="prepend">Add before the note</NativeSelectOption>
          </NativeSelect>
          <div className="grid gap-1 sm:col-span-2">
            <label htmlFor={`${rowId}-note`} className="text-sm text-muted-foreground">
              Note text
            </label>
            <Input
              id={`${rowId}-note`}
              value={a.noteValue}
              autoComplete="off"
              maxLength={AUTOMATION_LIMITS.maxNoteLength}
              onChange={(e) => onChange({ noteValue: e.target.value })}
            />
          </div>
        </>
      )}
    </>
  );
}
