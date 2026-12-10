import Big from 'big.js';
import { useId, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldContent, FieldDescription, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Switch } from '~/components/ui/switch';
import { apiSend } from '~/lib/api-client';
import { trackerRefusalMessage } from '~/lib/trackers';

import { orderTree } from '@mt/shared';
import type { CategoryDto, TrackerDto } from '@mt/shared';

/** A positive decimal with a point, as the API takes it. */
const DECIMAL = /^\d+(\.\d+)?$/;

interface Props {
  open: boolean;
  /** The tracker to edit; null makes a new one. */
  tracker: TrackerDto | null;
  categories: CategoryDto[];
  /** The currencies a limit can be in; the base currency first is the default. */
  currencies: string[];
  baseCurrencyCode: string | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

/**
 * "New tracker" and "Edit tracker": a name, whether it adds transactions by category on its own (then which
 * categories), the dates and a limit with its currency. It hangs from the top, since the categories come and go with
 * the switch.
 */
export function TrackerDialog({ open, tracker, categories, currencies, baseCurrencyCode, onClose, onSaved }: Props) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={tracker ? `Edit tracker ${tracker.name}` : 'New tracker'}
      anchor="top"
      wide
    >
      {open && (
        <TrackerForm
          key={tracker?.id ?? 'new'}
          tracker={tracker}
          categories={categories}
          currencies={currencies}
          baseCurrencyCode={baseCurrencyCode}
          onCancel={onClose}
          onSaved={onSaved}
        />
      )}
    </FormDialog>
  );
}

function TrackerForm({
  tracker,
  categories,
  currencies,
  baseCurrencyCode,
  onCancel,
  onSaved,
}: Omit<Props, 'open' | 'onClose'> & { onCancel: () => void }) {
  const id = useId();
  const [autoAdd, setAutoAdd] = useState(tracker?.autoAdd ?? false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(tracker?.categoryIds ?? []));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // An archived category stays on offer only while the tracker already counts it.
  const options = orderTree(
    categories.filter(
      (c) => c.type === 'custom' && (!c.archived || chosen.has(c.id) || tracker?.categoryIds.includes(c.id)),
    ),
  );
  const limitCurrencies = [
    ...new Set([
      ...(tracker?.limit ? [tracker.limit.currencyCode] : []),
      ...(baseCurrencyCode ? [baseCurrencyCode] : []),
      ...currencies,
    ]),
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = String(data.get('limit')).trim();
    if (amount !== '' && (!DECIMAL.test(amount) || new Big(amount).lte(0))) {
      setError('The limit must be a number above 0, such as 250 or 99.90. Leave it empty for no limit.');
      return;
    }
    const day = (name: string) => String(data.get(name)) || null;
    const body = {
      name: String(data.get('name')).trim(),
      autoAdd,
      categoryIds: autoAdd ? [...chosen] : [],
      startDate: day('startDate'),
      endDate: day('endDate'),
      limit: amount === '' ? null : { amount, currencyCode: String(data.get('currencyCode')) },
    };
    setError(null);
    setPending(true);
    try {
      await (tracker ? apiSend('PATCH', `/api/trackers/${tracker.id}`, body) : apiSend('POST', '/api/trackers', body));
      await onSaved();
    } catch (e) {
      setError(trackerRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  const toggle = (categoryId: string, checked: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (checked) next.add(categoryId);
      else next.delete(categoryId);
      return next;
    });

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-4">
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={tracker?.name ?? ''} />
      </Field>

      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${id}-auto`}>Add transactions automatically</FieldLabel>
          <FieldDescription id={`${id}-auto-hint`}>
            {autoAdd
              ? 'Every transaction in the chosen categories and dates counts.'
              : 'Pick its transactions on Transactions with Add to tracker.'}
          </FieldDescription>
        </FieldContent>
        <Switch id={`${id}-auto`} checked={autoAdd} onCheckedChange={setAutoAdd} aria-describedby={`${id}-auto-hint`} />
      </Field>

      {autoAdd && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Categories</legend>
          <p className="text-sm font-medium tabular-nums" aria-live="polite">
            {chosen.size} of {options.length} selected
          </p>
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground">No categories yet. Add some in Settings, Categories.</p>
          ) : (
            <div className="max-h-[min(24rem,50dvh)] overflow-y-auto overscroll-contain rounded-lg border px-3 py-2">
              {options.map(({ item, depth }) => (
                <label
                  key={item.id}
                  className="flex min-h-9 items-center gap-2 text-sm wrap-anywhere pointer-coarse:min-h-11"
                  style={{ paddingInlineStart: `${(depth - 1) * 1.5}rem` }}
                >
                  <Checkbox
                    checked={chosen.has(item.id)}
                    onCheckedChange={(checked) => toggle(item.id, checked === true)}
                    aria-describedby={item.archived ? `${id}-${item.id}-archived` : undefined}
                  />
                  <span className={depth === 1 ? 'font-medium' : undefined}>{item.name}</span>
                  {item.archived && (
                    <Badge id={`${id}-${item.id}-archived`} variant="secondary" className="ml-auto font-normal">
                      Archived
                    </Badge>
                  )}
                </label>
              ))}
            </div>
          )}
          <p className="text-sm text-muted-foreground">Subcategories count with their parent.</p>
        </fieldset>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-start`}>Start date</FieldLabel>
          <Input id={`${id}-start`} name="startDate" type="date" defaultValue={tracker?.startDate ?? ''} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-end`}>End date</FieldLabel>
          <Input id={`${id}-end`} name="endDate" type="date" defaultValue={tracker?.endDate ?? ''} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-limit`}>Limit</FieldLabel>
          <Input
            id={`${id}-limit`}
            name="limit"
            inputMode="decimal"
            autoComplete="off"
            aria-describedby={`${id}-limit-hint`}
            defaultValue={tracker?.limit?.amount ?? ''}
          />
          <FieldDescription id={`${id}-limit-hint`}>Leave it empty for no limit.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-currency`}>Limit currency</FieldLabel>
          <NativeSelect
            id={`${id}-currency`}
            name="currencyCode"
            defaultValue={tracker?.limit?.currencyCode ?? baseCurrencyCode ?? limitCurrencies[0]}
          >
            {limitCurrencies.map((code) => (
              <NativeSelectOption key={code} value={code}>
                {code}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <FormError message={error} />
      <div className="flex flex-wrap gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          {tracker ? 'Save tracker' : 'Create tracker'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
