import { useRouter } from '@tanstack/react-router';
import { SlidersHorizontal } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '~/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { useIsMobile } from '~/hooks/use-mobile';
import { apiSend } from '~/lib/api-client';
import { cn } from '~/lib/utils';

import {
  FIRE_DEFAULTS,
  FIRE_TARGET_TYPES,
  fireAssumptions,
  type FireAssumptions,
  type FireTargetType,
  type ResolvedFireAssumptions,
} from '@mt/shared/fire';

const TYPE_LABEL: Record<FireTargetType, string> = { lean: 'Lean', regular: 'Regular', fat: 'Fat' };
const TYPE_HINT: Record<FireTargetType, string> = {
  lean: '70% of the regular number',
  regular: '100%',
  fat: '150% of the regular number',
};

type Draft = { withdrawalRatePct: string; expectedReturnPct: string; inflationPct: string; birthYear: string } & {
  targetType: FireTargetType;
};
type Errors = Partial<Record<'withdrawalRatePct' | 'expectedReturnPct' | 'inflationPct' | 'birthYear', string>>;

const draftOf = (assumptions: ResolvedFireAssumptions): Draft => ({
  withdrawalRatePct: String(assumptions.withdrawalRatePct),
  expectedReturnPct: String(assumptions.expectedReturnPct),
  inflationPct: String(assumptions.inflationPct),
  targetType: assumptions.targetType,
  birthYear: assumptions.birthYear === null ? '' : String(assumptions.birthYear),
});

const NUMBER = /^-?\d+(\.\d+)?$/;
const RANGES = {
  withdrawalRatePct: 'Enter a rate from 1 to 10.',
  expectedReturnPct: 'Enter a return from -10 to 30.',
  inflationPct: 'Enter an inflation from 0 to 30.',
  birthYear: 'Enter a year from 1900 to 2100, or leave it empty.',
} as const;

/** The draft as a `fire` preference, or the message of each field that is not valid. */
function parse(draft: Draft): { value: FireAssumptions } | { errors: Errors } {
  const value: Record<string, unknown> = { targetType: draft.targetType };
  const errors: Errors = {};
  for (const key of ['withdrawalRatePct', 'expectedReturnPct', 'inflationPct', 'birthYear'] as const) {
    const text = draft[key].trim();
    if (key === 'birthYear' && text === '') continue;
    const number = NUMBER.test(text) ? Number(text) : NaN;
    const checked = fireAssumptions.shape[key].safeParse(number);
    if (checked.success) value[key] = number;
    else errors[key] = RANGES[key];
  }
  return Object.keys(errors).length > 0 ? { errors } : { value: value as FireAssumptions };
}

const sameAsDefault = (assumptions: ResolvedFireAssumptions) =>
  (Object.keys(FIRE_DEFAULTS) as (keyof ResolvedFireAssumptions)[]).every(
    (key) => assumptions[key] === FIRE_DEFAULTS[key],
  );

/**
 * The FIRE widget's "Assumptions" button and its sheet: bottom on phones, right from 768px. Save stores the five
 * fields as the preference `fire`; "Reset to default" (only while one differs from its default) stores `null`.
 * Either closes the sheet and reloads the page data; a failure keeps the sheet and shows a toast.
 */
export function FireAssumptionsSheet({
  assumptions,
  className,
}: {
  assumptions: ResolvedFireAssumptions;
  className?: string;
}) {
  const router = useRouter();
  const mobile = useIsMobile();
  const baseId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftOf(assumptions));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const show = () => {
    setDraft(draftOf(assumptions));
    setErrors({});
    setOpen(true);
  };
  const close = () => !saving && setOpen(false);

  const store = async (fire: FireAssumptions | null) => {
    setSaving(true);
    try {
      await apiSend('PATCH', '/api/settings/preferences', { fire });
      setOpen(false);
      await router.invalidate({ sync: true });
    } catch {
      toast.error('Could not save the FIRE assumptions. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parse(draft);
    if ('errors' in parsed) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    void store(parsed.value);
  };

  const numberField = (key: keyof Errors, label: string, description: string, inputMode: 'decimal' | 'numeric') => {
    const id = `${baseId}-${key}`;
    const error = errors[key];
    return (
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Input
          id={id}
          value={draft[key]}
          inputMode={inputMode}
          autoComplete="off"
          disabled={saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
        />
        {error ? (
          <FieldError id={`${id}-error`}>{error}</FieldError>
        ) : (
          <FieldDescription id={`${id}-hint`}>{description}</FieldDescription>
        )}
      </Field>
    );
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? show() : close())}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          <SlidersHorizontal aria-hidden="true" />
          Assumptions
        </Button>
      </SheetTrigger>
      <SheetContent
        side={mobile ? 'bottom' : 'right'}
        className={cn('gap-0 overflow-y-auto', mobile && 'max-h-[92dvh] rounded-t-xl')}
      >
        <SheetHeader className="pr-12">
          <SheetTitle className="font-heading text-lg">FIRE assumptions</SheetTitle>
          <SheetDescription>The rates and the target the FIRE progress is measured against.</SheetDescription>
        </SheetHeader>
        <form noValidate onSubmit={submit} className="grid gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {numberField(
            'withdrawalRatePct',
            'Withdrawal rate (%)',
            'The share of the FIRE number spent a year.',
            'decimal',
          )}
          {numberField(
            'expectedReturnPct',
            'Expected return (%)',
            'The yearly return of your assets, before inflation.',
            'decimal',
          )}
          {numberField('inflationPct', 'Inflation (%)', 'The yearly rise in prices.', 'decimal')}
          <Field>
            <FieldLabel id={`${baseId}-type`}>FIRE number</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby={`${baseId}-type`}
              value={draft.targetType}
              disabled={saving}
              onValueChange={(next) => {
                if (next) setDraft((current) => ({ ...current, targetType: next as FireTargetType }));
              }}
            >
              {FIRE_TARGET_TYPES.map((type) => (
                <ToggleGroupItem key={type} value={type} aria-label={TYPE_LABEL[type]}>
                  {TYPE_LABEL[type]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldDescription>{TYPE_HINT[draft.targetType]}</FieldDescription>
          </Field>
          {numberField('birthYear', 'Birth year', 'Optional. Shows your age at FIRE.', 'numeric')}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" disabled={saving}>
              Save
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>
              Cancel
            </Button>
            {!sameAsDefault(assumptions) && (
              <Button
                type="button"
                variant="outline"
                className="sm:ml-auto"
                disabled={saving}
                onClick={() => void store(null)}
              >
                Reset to default
              </Button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
