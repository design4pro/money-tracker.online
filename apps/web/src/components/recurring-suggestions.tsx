import { useEffect, useId, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { AMOUNT_COLUMN, Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { apiGet, apiSend } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { scheduleText } from '~/lib/recurrence-text';

import type { AccountDto, RecurringCandidateDto, RecurringPaymentDto } from '@mt/shared';

const TITLE = 'Suggested recurring payments';

const CONFIDENCE: Record<RecurringCandidateDto['confidence'], string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
};

// List pattern (DESIGN.md, Tables): below a 48rem table each suggestion is the name and the amount, then how it
// repeats, then its actions. Below 24rem the amount's box is 7.5rem, as in the rules table, so the name keeps its room.
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_10rem] @max-3xl:gap-x-3 @max-3xl:gap-y-1 @max-3xl:p-2 @max-[24rem]:grid-cols-[minmax(0,1fr)_7.5rem]';
const LIST_CELL = '@max-3xl:p-0';
const LIST_LINE = `${LIST_CELL} @max-3xl:col-span-2`;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/**
 * The recurring payments found in the transaction history that no rule covers yet. They are loaded again whenever
 * `rules` changes. The section is not there when there are none. Add hands the suggestion to the caller; Dismiss
 * drops its row once the API has stored the dismissal.
 */
export function RecurringSuggestions({
  rules,
  accounts,
  onAdd,
  onDismissed,
}: {
  rules: RecurringPaymentDto[];
  accounts: AccountDto[];
  onAdd: (candidate: RecurringCandidateDto) => void;
  onDismissed: (signature: string) => void;
}) {
  const id = useId();
  const [candidates, setCandidates] = useState<RecurringCandidateDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dismissError, setDismissError] = useState<string | null>(null);
  // Kept apart from the loaded list, so an answer that was under way during a dismissal does not bring the row back.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const shown = candidates?.filter((candidate) => !dismissed.has(candidate.signature));
  /** The Dismiss buttons by signature, and the one that takes focus when the row the user was on goes. */
  const dismissButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef<string | null>(null);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    setDismissError(null);
    apiGet<RecurringCandidateDto[]>('/api/recurring/candidates').then(
      (loaded) => !stale && setCandidates(loaded),
      (e: unknown) => !stale && setLoadError(message(e)),
    );
    return () => {
      stale = true;
    };
  }, [rules, attempt]);

  useEffect(() => {
    if (focusNext.current === null) return;
    // With no row left the section is gone, so the page's content takes focus.
    (dismissButtons.current.get(focusNext.current) ?? document.getElementById('main'))?.focus();
    focusNext.current = null;
  }, [dismissed]);

  async function dismiss(signature: string) {
    setDismissError(null);
    try {
      await apiSend('POST', '/api/recurring/candidates/dismiss', { signature });
    } catch (e) {
      setDismissError(message(e));
      return;
    }
    const at = shown?.findIndex((candidate) => candidate.signature === signature) ?? -1;
    focusNext.current = (shown?.[at + 1] ?? shown?.[at - 1])?.signature ?? '';
    setDismissed((current) => new Set(current).add(signature));
    onDismissed(signature);
  }

  if (shown?.length === 0 && !loadError) return null;

  return (
    <section aria-labelledby={`${id}-title`} className="mt-6">
      <Card>
        <CardHeader>
          <CardTitle id={`${id}-title`} role="heading" aria-level={2} className="text-lg">
            {TITLE}
          </CardTitle>
        </CardHeader>
        <CardContent className="@container flex flex-col gap-3">
          <FormError message={dismissError} />
          {loadError ? (
            <div className="flex flex-col items-start gap-3">
              <FormError message={loadError} />
              <Button type="button" variant="outline" onClick={() => setAttempt(attempt + 1)}>
                Try again
              </Button>
            </div>
          ) : !shown ? (
            <div role="status" className="flex flex-col gap-2">
              <span className="sr-only">Loading suggested recurring payments</span>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <Table aria-labelledby={`${id}-title`} className="table-fixed @max-3xl:block">
              <TableHeader className="@max-3xl:hidden">
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col">Name</TableHead>
                  <TableHead scope="col" className="w-[35%]">
                    Pattern
                  </TableHead>
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Amount
                  </TableHead>
                  <TableHead scope="col" className="w-44">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-3xl:block">
                {shown.map((candidate) => (
                  <TableRow key={candidate.signature} className={LIST_ROW}>
                    <TableCell className={`min-w-0 ${LIST_CELL}`}>
                      <span className="block truncate font-medium" title={candidate.name}>
                        {candidate.name}
                      </span>
                      <span className="block truncate text-caption text-muted-foreground">
                        {accountNames.get(candidate.accountId)}
                      </span>
                    </TableCell>
                    <TableCell className={`whitespace-normal ${LIST_LINE} @max-3xl:row-start-2`}>
                      <span className="block">
                        {scheduleText(candidate)} · Seen {candidate.occurrenceCount} times
                      </span>
                      <span className="block text-caption text-muted-foreground">
                        Last <time dateTime={candidate.lastDate}>{formatDate(candidate.lastDate)}</time> ·{' '}
                        {CONFIDENCE[candidate.confidence]}
                      </span>
                    </TableCell>
                    <TableCell
                      className={`text-right [--amount-box:10rem] @max-[24rem]:[--amount-box:7.5rem] ${LIST_CELL} @max-3xl:col-start-2 @max-3xl:row-start-1`}
                    >
                      <Money
                        amount={candidate.amount}
                        currency={candidate.currencyCode}
                        flow={candidate.type === 'income' ? 'in' : 'out'}
                        fit="var(--amount-box)"
                        wrap
                        className="@min-[24rem]:whitespace-nowrap"
                      />
                    </TableCell>
                    <TableCell className={`${LIST_LINE} @max-3xl:row-start-3`}>
                      <div className="flex justify-end gap-2 @max-3xl:justify-start">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Add suggestion ${candidate.name}`}
                          onClick={() => onAdd(candidate)}
                        >
                          Add
                        </Button>
                        <Button
                          ref={(button) => {
                            if (button) dismissButtons.current.set(candidate.signature, button);
                            else dismissButtons.current.delete(candidate.signature);
                          }}
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Dismiss suggestion ${candidate.name}`}
                          onClick={() => void dismiss(candidate.signature)}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
