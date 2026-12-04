import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Progress } from '~/components/ui/progress';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatDate, formatPercent } from '~/lib/format';

import type { AccountDto, GoalDto } from '@mt/shared';

interface Props {
  goals: GoalDto[];
  accounts: AccountDto[];
  onChanged: () => void | Promise<void>;
}

const PROGRESS_TEXT: Record<GoalDto['progress'], string> = {
  no_accounts: 'No accounts linked',
  in_progress: 'In progress',
  reached: 'Reached',
  overdue: 'Past the target date',
};

/**
 * While amounts are hidden, "In progress", "Reached" and "Past the target date" all read as this, so the words do not
 * tell how far a goal is or whether it was reached by its date. "No accounts linked" stays.
 */
const PROGRESS_HIDDEN = 'Progress hidden';

const ERRORS: Record<string, string> = {
  share_over_capacity: 'The shares of this account would add up to more than 100% across your goals.',
};

/** Creates, edits and deletes savings goals and chooses which accounts back each of them. */
export function GoalsPanel({ goals, accounts, onChanged }: Props) {
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<GoalDto | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const amountsHidden = useAmountsHidden();
  const currencies = [...new Set(accounts.map((a) => a.currencyCode))].sort();

  // The form is reused for editing, so focus moves into it when a goal is picked (WCAG 2.4.3).
  useEffect(() => {
    if (editing) nameField.current?.focus();
  }, [editing]);

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError((code && ERRORS[code]) || (e instanceof Error ? e.message : 'Something went wrong. Try again.'));
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get('name')).trim(),
      targetAmount: String(data.get('targetAmount')).trim(),
      targetDate: String(data.get('targetDate')) || null,
    };
    void run(
      () =>
        editing
          ? apiSend('PATCH', `/api/goals/${editing.id}`, body)
          : apiSend('POST', '/api/goals', { ...body, currencyCode: String(data.get('currencyCode')) }),
      () => {
        setEditing(null);
        form.reset();
      },
    );
  }

  function handleLinks(event: FormEvent<HTMLFormElement>, goal: GoalDto) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const links: { accountId: string; sharePercent?: string; fixedAmount?: string }[] = [];
    for (const account of accounts) {
      const mode = String(data.get(`mode-${account.id}`));
      const value = String(data.get(`value-${account.id}`)).trim();
      if (mode === 'share') links.push({ accountId: account.id, sharePercent: value });
      if (mode === 'fixed') links.push({ accountId: account.id, fixedAmount: value });
    }
    void run(
      () => apiSend('PUT', `/api/goals/${goal.id}/accounts`, { accounts: links }),
      () => setLinking(null),
    );
  }

  return (
    <>
      {accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first. A goal is backed by your accounts.</p>
      ) : (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="text-lg">
              {editing ? `Edit goal ${editing.name}` : 'Add goal'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              key={editing?.id ?? 'new'}
              onSubmit={handleSubmit}
              className="grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-5"
            >
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>Goal name</FieldLabel>
                <Input
                  id={`${id}-name`}
                  name="name"
                  ref={nameField}
                  required
                  maxLength={100}
                  defaultValue={editing?.name ?? ''}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-target`}>Target amount</FieldLabel>
                <Input
                  id={`${id}-target`}
                  name="targetAmount"
                  inputMode="decimal"
                  required
                  defaultValue={editing?.targetAmount ?? ''}
                />
              </Field>
              {!editing && (
                <Field>
                  <FieldLabel htmlFor={`${id}-currency`}>Goal currency</FieldLabel>
                  <NativeSelect id={`${id}-currency`} name="currencyCode">
                    {currencies.map((code) => (
                      <NativeSelectOption key={code} value={code}>
                        {code}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor={`${id}-date`}>Target date</FieldLabel>
                <Input id={`${id}-date`} name="targetDate" type="date" defaultValue={editing?.targetDate ?? ''} />
              </Field>
              <div className="flex items-end gap-2">
                <Button type="submit" variant="outline" disabled={pending}>
                  {editing ? 'Save goal' : 'Add goal'}
                </Button>
                {editing && (
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}
      <FormError message={error} />

      {goals.length === 0 ? (
        <p className="text-muted-foreground">No goals yet.</p>
      ) : (
        // A widget grid by the content width, not the window's: at 768px the sidebar leaves about 24rem, room for
        // one card. Each card is as tall as its own content.
        <div className="@container">
          <ul className="grid items-start gap-4 @2xl:grid-cols-2 @6xl:grid-cols-3">
            {goals.map((goal) => (
              <li key={goal.id}>
                <Card>
                  <CardHeader>
                    <CardTitle role="heading" aria-level={2} className="text-lg">
                      {goal.name}
                    </CardTitle>
                  </CardHeader>
                  {/*
                   * Hiding amounts must not change a card's size or move anything in it, at any width. So every amount
                   * sits in a box whose width comes from the card, never from the amount, and is the last thing on its
                   * line; text that changes when amounts are hidden (the status) is last on its line too. Every goal
                   * with a target date has the "Needed each month" line ("Nothing more needed" once reached).
                   */}
                  <CardContent className="@container grid gap-3">
                    {/*
                     * A goal past its target shows a full bar; the text keeps the real percentage. While amounts are
                     * hidden every goal looks the same: an empty bar on the `fill` track with no value (no
                     * `aria-valuenow`), "••••" and "of ••••", and no percentage. The bar keeps its height.
                     */}
                    {amountsHidden ? (
                      <Progress
                        value={null}
                        className="bg-fill"
                        aria-label={`Progress of ${goal.name}`}
                        aria-valuetext="progress hidden"
                      />
                    ) : (
                      <Progress
                        value={Math.min(goal.percent, 100)}
                        aria-label={`Progress of ${goal.name}`}
                        aria-valuetext={formatPercent(goal.percent)}
                      />
                    )}
                    {/* The saved amount with the percentage at the bar's end, then the target. */}
                    <p className="grid">
                      <span className="flex items-center gap-2">
                        <span className="@container min-w-0 flex-1">
                          <Money amount={goal.backed} currency={goal.currencyCode} fit="100cqi" />
                        </span>
                        <span className="h-5 w-16 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                          {!amountsHidden && formatPercent(goal.percent)}
                        </span>
                      </span>
                      {/* The spaces are for screen readers and copied text; the flex gap spaces the words on screen. */}
                      <span className="flex gap-1">
                        {' '}
                        of{' '}
                        <span className="@container min-w-0 flex-1">
                          <Money amount={goal.targetAmount} currency={goal.currencyCode} fit="100cqi" />
                        </span>
                      </span>
                    </p>
                    {goal.accounts.some((a) => a.rateMissing) && (
                      <p role="status" className="text-sm">
                        No exchange rate is stored yet for{' '}
                        {goal.accounts
                          .filter((a) => a.rateMissing)
                          .map((a) => accounts.find((account) => account.id === a.accountId)?.name ?? a.accountId)
                          .join(', ')}
                        , so {goal.accounts.filter((a) => a.rateMissing).length === 1 ? 'it counts' : 'they count'} as
                        zero for now.
                      </p>
                    )}
                    <div className="text-sm text-muted-foreground">
                      <p>
                        {amountsHidden && goal.progress !== 'no_accounts'
                          ? PROGRESS_HIDDEN
                          : PROGRESS_TEXT[goal.progress]}
                        {goal.status !== 'active' && `, ${goal.status}`}
                      </p>
                      {goal.targetDate && (
                        <>
                          <p>Target {formatDate(goal.targetDate)}</p>
                          {/*
                           * Below a 28rem card the amount gets a line of its own, so 11 digits fit at 12px or more.
                           * A reached goal reads "Nothing more needed" instead; its amount's line stays, empty but
                           * one line tall, so the card is as tall as with an amount. Hidden, every goal shows
                           * "Needed each month: ••••", so the words do not mark a reached goal.
                           */}
                          <p className="grid @md:flex @md:gap-1">
                            {amountsHidden || goal.monthlyNeeded ? (
                              <>
                                <span>Needed each month: </span>
                                <span className="@container min-w-0 flex-1">
                                  <Money amount={goal.monthlyNeeded ?? '0'} currency={goal.currencyCode} fit="100cqi" />
                                </span>
                              </>
                            ) : (
                              <>
                                <span>Nothing more needed</span>
                                <span aria-hidden="true" className="min-h-[1lh]" />
                              </>
                            )}
                          </p>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Label htmlFor={`${id}-status-${goal.id}`} className="sr-only">
                        {`Status of ${goal.name}`}
                      </Label>
                      {/* The select's wrapper fills its parent, so this box sets the width and keeps the arrow inside. */}
                      <div className="w-32">
                        <NativeSelect
                          id={`${id}-status-${goal.id}`}
                          value={goal.status}
                          disabled={pending}
                          onChange={(e) =>
                            run(() => apiSend('PATCH', `/api/goals/${goal.id}`, { status: e.target.value }))
                          }
                        >
                          <NativeSelectOption value="active">Active</NativeSelectOption>
                          <NativeSelectOption value="paused">Paused</NativeSelectOption>
                          <NativeSelectOption value="archived">Archived</NativeSelectOption>
                        </NativeSelect>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Edit goal ${goal.name}`}
                        onClick={() => setEditing(goal)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-expanded={linking === goal.id}
                        aria-label={`Accounts of ${goal.name}`}
                        onClick={() => setLinking(linking === goal.id ? null : goal.id)}
                      >
                        Accounts
                      </Button>
                      {confirming === goal.id ? (
                        <>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={pending}
                            aria-label={`Confirm delete goal ${goal.name}`}
                            onClick={() =>
                              run(
                                () => apiSend('DELETE', `/api/goals/${goal.id}`),
                                () => setConfirming(null),
                              )
                            }
                          >
                            Confirm delete
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete goal ${goal.name}`}
                          onClick={() => setConfirming(goal.id)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                    {linking === goal.id && (
                      <LinksForm goal={goal} accounts={accounts} pending={pending} onSubmit={handleLinks} />
                    )}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/**
 * One row per account: not used, a share of what is left, or a fixed amount. An account in another currency counts at
 * the latest exchange rate, and its fixed amount is in the account's own currency.
 */
function LinksForm({
  goal,
  accounts,
  pending,
  onSubmit,
}: {
  goal: GoalDto;
  accounts: AccountDto[];
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>, goal: GoalDto) => void;
}) {
  return (
    <form onSubmit={(event) => onSubmit(event, goal)} className="grid gap-3" aria-label={`Accounts of ${goal.name}`}>
      {accounts.map((account) => {
        const current = goal.accounts.find((a) => a.accountId === account.id);
        const mode = current ? (current.sharePercent ? 'share' : 'fixed') : 'none';
        return (
          <div key={account.id} className="flex flex-wrap items-center gap-2">
            <span className="w-40">
              {account.name}
              {account.currencyCode !== goal.currencyCode && (
                <span className="block text-sm text-muted-foreground">{account.currencyCode}</span>
              )}
            </span>
            <NativeSelect
              name={`mode-${account.id}`}
              aria-label={`How ${account.name} backs ${goal.name}`}
              defaultValue={mode}
              className="w-44"
            >
              <NativeSelectOption value="none">Not used</NativeSelectOption>
              <NativeSelectOption value="share">Share of the rest (%)</NativeSelectOption>
              <NativeSelectOption value="fixed">Fixed amount</NativeSelectOption>
            </NativeSelect>
            <Input
              name={`value-${account.id}`}
              inputMode="decimal"
              aria-label={`Value for ${account.name}`}
              className="w-28"
              defaultValue={current?.sharePercent ?? current?.fixedAmount ?? ''}
            />
          </div>
        );
      })}
      {accounts.length === 0 && <p className="text-sm text-muted-foreground">No accounts yet.</p>}
      <div>
        <Button type="submit" variant="outline" disabled={pending || accounts.length === 0}>
          Save accounts
        </Button>
      </div>
    </form>
  );
}
