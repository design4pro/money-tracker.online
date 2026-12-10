import { Copy, FolderPlus, Pencil, Plus, StickyNote, Trash2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { Textarea } from '~/components/ui/textarea';
import { ApiError, apiSend } from '~/lib/api-client';
import { budgetSections, type SectionHeader } from '~/lib/budget-groups';
import { amountForInput, formatCount } from '~/lib/format';
import { monthLabel, shiftMonth } from '~/lib/months';
import { cn } from '~/lib/utils';

import { BUDGET_NOTE_MAX, categoryPath, orderTree } from '@mt/shared';
import type { BudgetDto, BudgetGroupDto, BudgetLineDto, BudgetTotalsDto, CategoryDto } from '@mt/shared';

interface Props {
  budget: BudgetDto;
  /** Needed to name the categories of a line. */
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
}

const CARRY_LABELS = {
  none: 'Nothing',
  floor: 'Unspent amount only',
  signed: 'Unspent and overspent amount',
} as const;

/** The badge of a line that carries its leftover into the next month; a line that carries nothing has none. */
const CARRY_BADGES = {
  floor: 'Carries unspent',
  signed: 'Carries unspent and overspent',
} as const;

/**
 * List pattern (DESIGN.md, Tables): below a 63rem container, where the table's fixed columns (53rem) would leave the
 * line's name less than 10rem, each budget line becomes a statement. The name (and its categories) and the "…" menu
 * come first, then one figure per line in the table's order: Assigned, Carried in, Spent and Left. Each figure has its
 * label on the left and its amount on the right, so an amount always has the row's width less its label, and no two
 * amounts share a line. The rows are as tall whether amounts show or are hidden.
 */
const LIST = {
  row: '@max-[63rem]:grid @max-[63rem]:grid-cols-[minmax(0,1fr)_auto] @max-[63rem]:items-center @max-[63rem]:gap-x-3 @max-[63rem]:gap-y-1 @max-[63rem]:px-3 @max-[63rem]:py-3',
  name: '@max-[63rem]:col-start-1 @max-[63rem]:row-start-1 @max-[63rem]:p-0',
  actions: '@max-[63rem]:col-start-2 @max-[63rem]:row-start-1 @max-[63rem]:p-0',
  assigned: '@max-[63rem]:col-span-2 @max-[63rem]:row-start-2 @max-[63rem]:p-0',
  carried:
    '@max-[63rem]:row-start-3 @max-[63rem]:col-span-2 @max-[63rem]:flex @max-[63rem]:justify-between @max-[63rem]:gap-3 @max-[63rem]:p-0 @max-[63rem]:text-caption @max-[63rem]:text-muted-foreground',
  spent:
    '@max-[63rem]:row-start-4 @max-[63rem]:col-span-2 @max-[63rem]:flex @max-[63rem]:justify-between @max-[63rem]:gap-3 @max-[63rem]:p-0 @max-[63rem]:text-caption @max-[63rem]:text-muted-foreground',
  remaining:
    '@max-[63rem]:row-start-5 @max-[63rem]:col-span-2 @max-[63rem]:flex @max-[63rem]:justify-between @max-[63rem]:gap-3 @max-[63rem]:p-0',
};

/**
 * A column's name, written next to the figure only in the list layout, where the header row is hidden. It stays
 * quiet (regular weight, muted) in every row, the total included, so only the figures carry weight.
 */
function ListLabel({ children, className }: { children: string; className?: string }) {
  return (
    <>
      <span className={cn('hidden font-normal whitespace-nowrap text-muted-foreground @max-[63rem]:inline', className)}>
        {children}
      </span>{' '}
    </>
  );
}

/**
 * A figure of the Assigned column that is not a field: the total, or a masked amount. In the table it ends at the
 * cell's right edge, like the other columns' figures, so an 11-digit total has the cell's whole width (more than
 * `AMOUNT_BOX`). In the list layout the label sits on the left and the figure on the right, as on the other lines.
 * A masked amount stands in for the field, so below a 20.5rem container it may wrap: its label then goes above it,
 * as the field's does (`STACKED`).
 */
function AssignedFigure({ children, wraps = false }: { children: ReactNode; wraps?: boolean }) {
  return (
    <span
      className={cn(
        'flex items-center justify-between gap-3 @min-[63rem]:justify-end',
        wraps && '@max-[20.5rem]:flex-wrap @max-[20.5rem]:gap-y-1',
      )}
    >
      {children}
    </span>
  );
}

/**
 * Below a 20.5rem container (phones narrower than 360px) the "Assigned" label of a line has a line of its own, 20px
 * tall, above the field or the masked amount, 4px apart.
 */
const STACKED = '@max-[20.5rem]:basis-full @max-[20.5rem]:leading-5';

/** A `pattern` that only `text` matches, character for character. */
function exactPattern(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/**
 * The Assigned field of a line. In the table it takes the cell's width less the Set button and the gap: 10.25rem
 * (164px) of the 14.5rem column. In the list it takes the row less the "Assigned" label and the Set button, up to
 * 16rem; below a 20.5rem container (phones narrower than 360px) the label goes above the field, so the field keeps the
 * row less the Set button. Either way a saved amount with 12 digits, as the field shows it when focused
 * ("987654321098.765": 140px at 14px, 160px at 16px in Inter's tabular figures), fits inside the padding: 146px at
 * 14px in the table; in the list at 16px, 165px at 360px, 180px at 375px and 194px at 320px.
 *
 * At rest (not focused, and still holding the saved amount) the field's own text is transparent and the saved amount
 * shows over it, grouped and without the code ("98,765,432,109.87"), shrunk to fit the field (`fit`, never below 12px).
 * So an amount within the design bound (12 digits with 3 decimals) is never cut to its first digits, which would read
 * as a smaller number. Focused, or once the text differs from the saved amount, the field shows what is typed. Both
 * show the digits the field holds: the saved amount padded to the currency's decimals and never rounded (`exact`:
 * "1,400.00" at rest and "1400.00" focused for 1400 PLN, "1,400.125" and "1400.125" for 1400.125), so focus only drops
 * the grouping. The resting figure holds at least what the focused field shows whole, 12 digits with 3 decimals; an
 * amount longer than the field at 12px ends in "…" at rest, as it scrolls when focused. Only the ring animates: the
 * text and the figure swap at once, so the two never show together. The figure is `aria-hidden`; screen readers hear
 * the field's value. The figure sits inside the field's padding (8px each side), and so does typed text, which is set
 * with `geometricPrecision` like the figure, so its width is the same on every platform.
 */
function AssignedField({ line, currency }: { line: BudgetLineDto; currency: string }) {
  const saved = amountForInput(line.assigned, currency);
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(saved);
  // A newly saved amount (after Set, or another month) replaces the draft, so the field shows it without a remount.
  const [base, setBase] = useState(saved);
  if (base !== saved) {
    setBase(saved);
    setDraft(saved);
  }
  // The field is server-rendered, and a browser may put text typed before a reload or a Back back into it before
  // hydration, without an input event (Firefox does, unless autocomplete is off). The draft starts from what the field
  // holds, so the resting figure shows only when the field really holds the saved amount.
  const [hydrated, setHydrated] = useState(false);
  useLayoutEffect(() => {
    const value = field.current?.value;
    if (value !== undefined) setDraft(value);
    setHydrated(true);
  }, []);
  const atRest = draft === saved;
  return (
    <span className="relative min-w-0 flex-1 @max-[63rem]:max-w-64">
      <Input
        ref={field}
        name="amount"
        inputMode="decimal"
        autoComplete="off"
        aria-label={`Assigned for ${line.name}`}
        // Until hydration only CSS can tell that the text differs from the saved amount: text typed into the
        // server-rendered field does not match this pattern, so the field is `:invalid` and shows its text. Once
        // hydrated the draft decides, and the pattern goes, so a new amount is never announced as invalid.
        pattern={hydrated ? undefined : exactPattern(saved)}
        className={cn(
          'peer px-2 text-right tabular-nums transition-[box-shadow] [text-rendering:geometricPrecision]',
          atRest && 'text-transparent focus:text-foreground invalid:text-foreground',
        )}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      {atRest && (
        <span
          aria-hidden="true"
          className="@container pointer-events-none absolute inset-y-0 right-2.25 left-2.25 flex items-center justify-end text-base peer-invalid:hidden peer-focus:hidden md:text-sm"
        >
          <Money
            amount={line.assigned}
            currency={currency}
            code={false}
            exact
            fit="100cqi"
            className="min-w-0 truncate"
          />
        </span>
      )}
    </span>
  );
}

/** The four figures of a row that adds lines up (a group's subtotal, the month's total), in the lines' columns. */
function TotalsCells({ totals, currency }: { totals: BudgetTotalsDto; currency: string }) {
  return (
    <>
      <TableCell className={LIST.assigned}>
        <AssignedFigure>
          <ListLabel>Assigned</ListLabel>
          <Money amount={totals.assigned} currency={currency} fit={AMOUNT_BOX} />
        </AssignedFigure>
      </TableCell>
      <TableCell className={cn('text-right', LIST.carried)}>
        <ListLabel>Carried in</ListLabel>
        <Money amount={totals.carriedIn} currency={currency} fit={AMOUNT_BOX} />
      </TableCell>
      <TableCell className={cn('text-right', LIST.spent)}>
        <ListLabel>Spent</ListLabel>
        <Money amount={totals.spent} currency={currency} fit={AMOUNT_BOX} />
      </TableCell>
      <TableCell className={cn('text-right', LIST.remaining)}>
        <ListLabel>Left</ListLabel>
        <Money amount={totals.remaining} currency={currency} fit={AMOUNT_BOX} />
      </TableCell>
    </>
  );
}

/**
 * The first row of a group's section: the group's name as the header of its rows (`scope="rowgroup"`) and its
 * subtotals in the lines' columns; in the list layout a statement, like a line. A group has Rename and Delete; "No
 * group" has no actions.
 */
function SectionHeaderRow({
  header,
  currency,
  onRename,
  onDelete,
}: {
  header: SectionHeader;
  currency: string;
  onRename: (group: BudgetGroupDto) => void;
  onDelete: (group: BudgetGroupDto) => void;
}) {
  const { group } = header;
  return (
    <TableRow data-slot="group-row" className={cn(LIST.row, 'font-medium')}>
      <TableHead scope="rowgroup" className={cn('h-auto', LIST.name)}>
        <span className="block truncate font-heading text-base font-semibold" title={header.name}>
          {header.name}
        </span>
      </TableHead>
      <TotalsCells totals={header.totals} currency={currency} />
      {group ? (
        <TableCell className={cn('py-1', LIST.actions)}>
          <RowActions
            name={`group ${group.name}`}
            primary={{ label: 'Rename', icon: Pencil, onSelect: () => onRename(group) }}
            items={[{ label: 'Delete', icon: Trash2, destructive: true, onSelect: () => onDelete(group) }]}
            collapse
          />
        </TableCell>
      ) : (
        <ActionsSpacer />
      )}
    </TableRow>
  );
}

/** In the list layout this keeps the "…" button's height, so a row without actions starts as tall as a line's. */
function ActionsSpacer() {
  return (
    <TableCell className={LIST.actions} aria-hidden="true">
      <span className="hidden size-9 pointer-coarse:size-11 @max-[63rem]:block" />
    </TableCell>
  );
}

/**
 * A line's name and what describes it (DS1). The name has the first line to itself and truncates only when it is
 * longer than the row (its `title` whole). The badges (carry, note) and the categories caption share the second line:
 * the badges never shrink, and the caption takes what they leave, truncating first; with less than 6rem left it moves
 * to a line of its own.
 */
function LineName({ line, categories }: { line: BudgetLineDto; categories: string }) {
  const carry = line.carry === 'none' ? null : CARRY_BADGES[line.carry];
  return (
    <>
      <span className="block truncate font-medium" title={line.name}>
        {line.name}
      </span>
      {(carry || line.note || categories) && (
        <span data-slot="line-details" className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {carry && (
            <Badge variant="secondary" className="font-normal">
              {carry}
            </Badge>
          )}
          {line.note && (
            <Badge variant="outline" className="font-normal" title={line.note}>
              <StickyNote aria-hidden="true" />
              Note
            </Badge>
          )}
          {categories && (
            <span className="min-w-24 flex-[1_1_0%] truncate text-caption text-muted-foreground" title={categories}>
              {categories}
            </span>
          )}
        </span>
      )}
    </>
  );
}

/** The note of a line for a month: a field with its count; an empty note deletes it. */
function LineNoteForm({
  line,
  error,
  pending,
  onSubmit,
  onCancel,
}: {
  line: BudgetLineDto;
  error: string | null;
  pending: boolean;
  onSubmit: (note: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(line.note ?? '');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(draft);
      }}
      className="grid gap-4"
    >
      <div className="grid gap-2">
        <Label htmlFor={`${id}-note`}>Note</Label>
        <Textarea
          id={`${id}-note`}
          name="note"
          maxLength={BUDGET_NOTE_MAX}
          rows={4}
          aria-describedby={`${id}-hint`}
          className="max-h-64 min-h-24"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <p id={`${id}-hint`} className="flex justify-between gap-3 text-caption text-muted-foreground">
          <span>Leave it empty to remove the note.</span>
          <span className="tabular-nums">
            {formatCount(draft.length)}/{formatCount(BUDGET_NOTE_MAX)}
          </span>
        </p>
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          Save note
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A month of the budget: assign amounts to lines, see what is spent and left, add, edit and delete lines. */
export function BudgetView({ budget, categories, onChanged }: Props) {
  // While amounts are hidden, "Assigned" shows the masked amount instead of its field; showing amounts brings it back.
  const amountsHidden = useAmountsHidden();
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<BudgetLineDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState<BudgetLineDto | null>(null);
  // The group form: `'new'` adds a group, a group renames it.
  const [groupForm, setGroupForm] = useState<BudgetGroupDto | 'new' | null>(null);
  const [confirmingGroup, setConfirmingGroup] = useState<BudgetGroupDto | null>(null);
  const [noteLine, setNoteLine] = useState<BudgetLineDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const currency = budget.currencyCode ?? '';
  const month = monthLabel(budget.month);
  const selectable = orderTree(categories.filter((c) => c.type === 'custom')).map(({ item }) => item);
  const formOpen = adding || editing !== null;
  const dialogOpen = formOpen || confirming !== null || groupForm !== null || confirmingGroup !== null || !!noteLine;

  function closeForm() {
    setAdding(false);
    setEditing(null);
    setError(null);
  }

  function closeGroupForm() {
    setGroupForm(null);
    setError(null);
  }

  function closeNote() {
    setNoteLine(null);
    setError(null);
  }

  // The dialog opens with focus in the line's name (WCAG 2.4.3).
  useEffect(() => {
    if (formOpen) nameField.current?.focus();
  }, [formOpen]);

  // Set is disabled while it saves, which drops keyboard focus to the page; once enabled again, focus returns to it.
  const setButton = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const button = setButton.current;
    if (pending || !button) return;
    setButton.current = null;
    if (button.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
      button.focus();
    }
  }, [pending]);

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'A category can belong to one line only. Remove it from the other line first.'
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  function handleLineSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get('name')).trim(),
      categoryIds: data.getAll('categoryId').map(String),
      carry: String(data.get('carry')),
      // The field is there only when a group exists; without it a new line is ungrouped and an edit keeps its group.
      ...(data.has('groupId') ? { groupId: String(data.get('groupId')) || null } : {}),
    };
    void run(
      () =>
        editing
          ? apiSend('PATCH', `/api/budget/lines/${editing.id}`, body)
          : apiSend('POST', '/api/budget/lines', body),
      () => {
        form.reset();
        closeForm();
      },
    );
  }

  function handleGroupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { name: String(new FormData(event.currentTarget).get('name')).trim() };
    void run(
      () =>
        groupForm && groupForm !== 'new'
          ? apiSend('PATCH', `/api/budget/groups/${groupForm.id}`, body)
          : apiSend('POST', '/api/budget/groups', body),
      () => setGroupForm(null),
    );
  }

  function handleAssign(event: FormEvent<HTMLFormElement>, line: BudgetLineDto) {
    event.preventDefault();
    setButton.current = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const amount = String(new FormData(event.currentTarget).get('amount')).trim() || '0';
    void run(() => apiSend('PUT', `/api/budget/lines/${line.id}/assignments/${budget.month}`, { amount }));
  }

  async function copyFromPreviousMonth() {
    await run(async () => {
      const { copied } = await apiSend<{ copied: number }>('POST', '/api/budget/copy', {
        from: shiftMonth(budget.month, -1),
        to: budget.month,
      });
      setNotice(copied === 0 ? 'Nothing to copy.' : `Copied ${copied} ${copied === 1 ? 'assignment' : 'assignments'}.`);
    });
  }

  const names = (line: BudgetLineDto) =>
    line.categoryIds.map((categoryId) => categoryPath(categoryId, categories)).join(', ');

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add line
        </Button>
        <Button type="button" variant="outline" onClick={() => setGroupForm('new')}>
          <FolderPlus aria-hidden="true" />
          Add group
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => void copyFromPreviousMonth()}>
          <Copy aria-hidden="true" />
          Copy previous month
        </Button>
        {notice && (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        )}
      </div>
      {/* Errors of the line form and of a delete show inside their dialogs; the rest show here. */}
      {!dialogOpen && <FormError message={error} />}

      <FormDialog open={formOpen} onClose={closeForm} title={editing ? `Edit line ${editing.name}` : 'Add budget line'}>
        <form key={editing?.id ?? 'new'} onSubmit={handleLineSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>Line name</Label>
            <Input
              id={`${id}-name`}
              name="name"
              ref={nameField}
              required
              maxLength={200}
              defaultValue={editing?.name ?? ''}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-carry`}>Carry over to the next month</Label>
            <NativeSelect id={`${id}-carry`} name="carry" defaultValue={editing?.carry ?? 'none'}>
              {Object.entries(CARRY_LABELS).map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {budget.groups.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-group`}>Group</Label>
              <NativeSelect id={`${id}-group`} name="groupId" defaultValue={editing?.groupId ?? ''}>
                <NativeSelectOption value="">No group</NativeSelectOption>
                {budget.groups.map((group) => (
                  <NativeSelectOption key={group.id} value={group.id}>
                    {group.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          )}
          {selectable.length > 0 && (
            <fieldset className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-medium">Categories counted in this line</legend>
              {selectable.map((category) => (
                <label key={category.id} className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox
                    name="categoryId"
                    value={category.id}
                    defaultChecked={editing?.categoryIds.includes(category.id) ?? false}
                  />
                  {categoryPath(category.id, categories)}
                </label>
              ))}
            </fieldset>
          )}
          <FormError message={error} />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" disabled={pending}>
              {editing ? 'Save line' : 'Add line'}
            </Button>
            <Button type="button" variant="outline" onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={confirming !== null}
        title={`Delete line ${confirming?.name ?? ''}?`}
        confirmLabel="Delete line"
        pending={pending}
        error={confirming ? error : null}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirming) return;
          void run(
            () => apiSend('DELETE', `/api/budget/lines/${confirming.id}`),
            () => setConfirming(null),
          );
        }}
      />

      <FormDialog
        open={groupForm !== null}
        onClose={closeGroupForm}
        title={groupForm && groupForm !== 'new' ? `Rename group ${groupForm.name}` : 'Add group'}
      >
        <form
          key={groupForm && groupForm !== 'new' ? groupForm.id : 'new'}
          onSubmit={handleGroupSubmit}
          className="grid gap-4"
        >
          <div className="grid gap-2">
            <Label htmlFor={`${id}-group-name`}>Group name</Label>
            <Input
              id={`${id}-group-name`}
              name="name"
              required
              maxLength={200}
              defaultValue={groupForm && groupForm !== 'new' ? groupForm.name : ''}
            />
          </div>
          <FormError message={error} />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" disabled={pending}>
              {groupForm && groupForm !== 'new' ? 'Save group' : 'Add group'}
            </Button>
            <Button type="button" variant="outline" onClick={closeGroupForm}>
              Cancel
            </Button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={confirmingGroup !== null}
        title={`Delete group ${confirmingGroup?.name ?? ''}?`}
        confirmLabel="Delete group"
        pending={pending}
        error={confirmingGroup ? error : null}
        onCancel={() => {
          setConfirmingGroup(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirmingGroup) return;
          void run(
            () => apiSend('DELETE', `/api/budget/groups/${confirmingGroup.id}`),
            () => setConfirmingGroup(null),
          );
        }}
      >
        Its lines stay, without a group.
      </ConfirmDialog>

      <FormDialog
        open={noteLine !== null}
        onClose={closeNote}
        title={`Note for ${month}`}
        description={noteLine ? `Line ${noteLine.name}` : undefined}
      >
        {noteLine && (
          <LineNoteForm
            key={noteLine.id}
            line={noteLine}
            error={error}
            pending={pending}
            onCancel={closeNote}
            onSubmit={(note) =>
              void run(
                () => apiSend('PUT', `/api/budget/lines/${noteLine.id}/notes/${budget.month}`, { note }),
                () => setNoteLine(null),
              )
            }
          />
        )}
      </FormDialog>

      {budget.lines.length === 0 && budget.groups.length === 0 ? (
        <p className="py-6 text-muted-foreground">No budget lines yet.</p>
      ) : (
        <div className="@container">
          <Table aria-label={`Budget for ${budget.month}`} className="table-fixed @max-[63rem]:block">
            <TableHeader className="@max-[63rem]:hidden">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Line</TableHead>
                <TableHead scope="col" className="w-58 text-right">
                  Assigned
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Carried in
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Spent
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Left
                </TableHead>
                <TableHead scope="col" className="w-22">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            {budgetSections(budget).map(({ key, header, lines }) => (
              <TableBody key={key} className="@max-[63rem]:block">
                {header && (
                  <SectionHeaderRow
                    header={header}
                    currency={currency}
                    onRename={(group) => {
                      setError(null);
                      setGroupForm(group);
                    }}
                    onDelete={(group) => {
                      setError(null);
                      setConfirmingGroup(group);
                    }}
                  />
                )}
                {lines.map((line) => (
                  <TableRow key={line.id} className={LIST.row}>
                    <TableCell className={LIST.name}>
                      <LineName line={line} categories={names(line)} />
                    </TableCell>
                    {amountsHidden ? (
                      // The dots end at the cell's right edge, like the total. The line is as tall as the
                      // field (36px, 44px on touch), so the rows below it stay where they were.
                      <TableCell className={cn(LIST.assigned, 'leading-9 pointer-coarse:leading-11')}>
                        <AssignedFigure wraps>
                          <ListLabel className={STACKED}>Assigned</ListLabel>
                          <Money amount={line.assigned} currency={currency} fit={AMOUNT_BOX} className="ml-auto" />
                        </AssignedFigure>
                      </TableCell>
                    ) : (
                      <TableCell className={LIST.assigned}>
                        <form
                          noValidate
                          onSubmit={(event) => handleAssign(event, line)}
                          className="flex items-center gap-2 @min-[63rem]:justify-end @max-[20.5rem]:flex-wrap @max-[20.5rem]:gap-y-1"
                        >
                          <span
                            aria-hidden="true"
                            className={cn('mr-auto hidden text-sm text-muted-foreground @max-[63rem]:inline', STACKED)}
                          >
                            Assigned
                          </span>
                          <AssignedField line={line} currency={currency} />
                          <Button
                            type="submit"
                            variant="outline"
                            size="sm"
                            className="px-2.5"
                            disabled={pending}
                            aria-label={`Set ${line.name}`}
                          >
                            Set
                          </Button>
                        </form>
                      </TableCell>
                    )}
                    <TableCell className={cn('text-right', LIST.carried)}>
                      <ListLabel>Carried in</ListLabel>
                      <Money amount={line.carriedIn} currency={currency} fit={AMOUNT_BOX} />
                    </TableCell>
                    <TableCell className={cn('text-right', LIST.spent)}>
                      <ListLabel>Spent</ListLabel>
                      <Money amount={line.spent} currency={currency} fit={AMOUNT_BOX} />
                    </TableCell>
                    <TableCell className={cn('text-right font-medium', LIST.remaining)}>
                      <ListLabel>Left</ListLabel>
                      {/*
                        In the table the minus and the danger colour say it; the list spells it out, before the amount, so
                        the amount ends where it would without the word. While amounts are hidden the word goes too, so an
                        overspent line looks like any other. The box is as wide as the line less its label.
                      */}
                      <span className="block @max-[63rem]:flex @max-[63rem]:min-w-0 @max-[63rem]:flex-1 @max-[63rem]:items-baseline @max-[63rem]:justify-end @max-[63rem]:gap-2">
                        {!amountsHidden && line.remaining.startsWith('-') && (
                          <span className="hidden text-sm leading-none font-normal text-destructive @max-[63rem]:inline">
                            overspent
                          </span>
                        )}
                        <Money amount={line.remaining} currency={currency} fit={AMOUNT_BOX} />
                      </span>
                    </TableCell>
                    <TableCell className={cn('py-1', LIST.actions)}>
                      <RowActions
                        name={`line ${line.name}`}
                        primary={{ label: 'Edit', icon: Pencil, onSelect: () => setEditing(line) }}
                        items={[
                          {
                            label: `Note for ${month}`,
                            icon: StickyNote,
                            onSelect: () => {
                              setError(null);
                              setNoteLine(line);
                            },
                          },
                          {
                            label: 'Delete',
                            icon: Trash2,
                            destructive: true,
                            onSelect: () => {
                              setError(null);
                              setConfirming(line);
                            },
                          },
                        ]}
                        collapse
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            ))}
            <TableFooter className="@max-[63rem]:block">
              <TableRow className={LIST.row}>
                <TableHead scope="row" className={cn('h-auto', LIST.name)}>
                  Total
                </TableHead>
                <TotalsCells totals={budget.totals} currency={currency} />
                <ActionsSpacer />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        Not in any line: <Money amount={budget.unbudgeted} currency={currency} />
      </p>
    </>
  );
}
