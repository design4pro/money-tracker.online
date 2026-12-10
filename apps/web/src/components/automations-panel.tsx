// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { AutomationDialog } from '~/components/automation-dialog';
import { FormError } from '~/components/form-error';
import { PageDataError } from '~/components/route-status';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { SectionNav } from '~/components/section-nav';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Switch } from '~/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatCount, formatDate } from '~/lib/format';
import { TRANSACTIONS_LINKS } from '~/lib/navigation';
import {
  automationRefusal,
  describeAutomation,
  moveAutomation,
  pausedMessage,
  type AutomationLookups,
} from '~/lib/transaction-automations';

import { AUTOMATION_LIMITS, type TransactionAutomationDto } from '@mt/shared';

interface Props {
  /** `null` when the list could not be loaded. */
  automations: TransactionAutomationDto[] | null;
  lookups: AutomationLookups;
  onChanged: () => void | Promise<void>;
}

/**
 * List pattern (DESIGN.md, Tables): below a 48rem container each automation has three lines. The name has the first,
 * with the switch and the "…" button at its end; then what it does, then how often it fired.
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-1 @max-3xl:px-3 @max-3xl:py-2.5';

const timesText = (count: number) => `Matched ${formatCount(count)} ${count === 1 ? 'time' : 'times'}`;

/** The `/transactions/automations` page: the automations in the order they run, and the actions on each. */
export function AutomationsPanel({ automations, lookups, onChanged }: Props) {
  // `undefined` is closed; `null` is the editor for a new automation.
  const [editing, setEditing] = useState<TransactionAutomationDto | null | undefined>(undefined);
  const [confirming, setConfirming] = useState<TransactionAutomationDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (automations === null) return <PageDataError what="Automations" />;

  /** `stale` words the refusal of an automation whose ids no longer exist, for one that says which record was lost. */
  async function run(call: () => Promise<unknown>, after?: () => void, stale?: string) {
    setError(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'stale_reference' && stale ? stale : automationRefusal(e).message);
      // A list that is out of date is read again, so the next try starts from what the server holds.
      await onChanged();
    } finally {
      setPending(false);
    }
  }

  const ids = automations.map((automation) => automation.id);
  const move = (automation: TransactionAutomationDto, direction: -1 | 1) =>
    run(() =>
      apiSend('PUT', '/api/transaction-automations/reorder', { ids: moveAutomation(ids, automation.id, direction) }),
    );

  const toggle = (automation: TransactionAutomationDto, isEnabled: boolean) =>
    run(
      () => apiSend('PATCH', `/api/transaction-automations/${automation.id}`, { isEnabled }),
      undefined,
      automation.pausedReason ? pausedMessage(automation.pausedReason) : undefined,
    );

  const atLimit = automations.length >= AUTOMATION_LIMITS.maxAutomations;

  return (
    <>
      <SectionNav label="Transactions" links={TRANSACTIONS_LINKS} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Automations</h1>
        <Button
          disabled={atLimit}
          onClick={() => {
            setError(null);
            setEditing(null);
          }}
        >
          <Plus aria-hidden="true" />
          New automation
        </Button>
      </div>
      <p className="mb-4 max-w-prose text-muted-foreground">
        When an imported transaction matches an automation, it changes the category, payee or note, adds tags or leaves
        the transaction out of statistics. They run from top to bottom; the first one that changes a transaction wins.
      </p>

      <AutomationDialog
        open={editing !== undefined}
        automation={editing ?? null}
        lookups={lookups}
        onClose={() => setEditing(undefined)}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={confirming !== null}
        title={`Delete automation "${confirming?.name ?? ''}"?`}
        confirmLabel="Delete automation"
        pending={pending}
        error={confirming ? error : null}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirming) return;
          void run(
            () => apiSend('DELETE', `/api/transaction-automations/${confirming.id}`),
            () => setConfirming(null),
          );
        }}
      >
        <p>Transactions it already changed stay as they are.</p>
      </ConfirmDialog>

      <FormError message={confirming ? null : error} />

      {automations.length === 0 ? (
        <p className="text-muted-foreground">No automations yet. Create one to categorize imported transactions.</p>
      ) : (
        <div className="@container">
          <Table aria-label="Automations" className="table-fixed @max-3xl:block">
            <TableHeader className="@max-3xl:hidden">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Automation</TableHead>
                <TableHead scope="col" className="w-44">
                  Matched
                </TableHead>
                <TableHead scope="col" className="w-24">
                  Enabled
                </TableHead>
                <TableHead scope="col" className="w-22">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-3xl:block">
              {automations.map((automation, index) => {
                const paused = automation.pausedReason;
                return (
                  <TableRow key={automation.id} className={LIST_ROW}>
                    <TableCell className="min-w-0 whitespace-normal @max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:p-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium" title={automation.name}>
                          {automation.name}
                        </span>
                        {paused && <Badge variant="warning">Paused</Badge>}
                      </div>
                      <p className="line-clamp-2 text-caption text-muted-foreground @max-3xl:hidden">
                        {describeAutomation(automation, lookups)}
                      </p>
                      {paused && <p className="text-caption text-warning @max-3xl:hidden">{pausedMessage(paused)}</p>}
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums @max-3xl:hidden">
                      <span className="block">{timesText(automation.matchCount)}</span>
                      {automation.lastMatchedAt && (
                        <span className="block text-caption">Last: {formatDate(automation.lastMatchedAt)}</span>
                      )}
                    </TableCell>
                    <TableCell className="@max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:p-0">
                      <Switch
                        checked={automation.isEnabled}
                        disabled={pending}
                        aria-label={`Enable automation ${automation.name}`}
                        onCheckedChange={(checked) => void toggle(automation, checked)}
                      />
                    </TableCell>
                    <TableCell className="py-1 @max-3xl:col-start-3 @max-3xl:row-start-1 @max-3xl:justify-self-end @max-3xl:p-0">
                      <RowActions
                        name={`automation ${automation.name}`}
                        collapse
                        primary={{
                          label: 'Edit',
                          icon: Pencil,
                          onSelect: () => {
                            setError(null);
                            setEditing(automation);
                          },
                        }}
                        items={[
                          {
                            label: 'Move up',
                            icon: ArrowUp,
                            disabled: index === 0 || pending,
                            onSelect: () => void move(automation, -1),
                          },
                          {
                            label: 'Move down',
                            icon: ArrowDown,
                            disabled: index === automations.length - 1 || pending,
                            onSelect: () => void move(automation, 1),
                          },
                          {
                            label: 'Delete',
                            icon: Trash2,
                            destructive: true,
                            onSelect: () => {
                              setError(null);
                              setConfirming(automation);
                            },
                          },
                        ]}
                      />
                    </TableCell>
                    {/* Below 48rem the description and the counts take lines of their own under the name. */}
                    <TableCell className="hidden p-0 whitespace-normal @max-3xl:col-span-3 @max-3xl:row-start-2 @max-3xl:block">
                      <p className="line-clamp-2 text-caption text-muted-foreground">
                        {describeAutomation(automation, lookups)}
                      </p>
                      {paused && <p className="text-caption text-warning">{pausedMessage(paused)}</p>}
                    </TableCell>
                    <TableCell className="hidden p-0 whitespace-normal @max-3xl:col-span-3 @max-3xl:row-start-3 @max-3xl:block">
                      <p className="text-caption text-muted-foreground">
                        {timesText(automation.matchCount)}
                        {automation.lastMatchedAt && ` · Last: ${formatDate(automation.lastMatchedAt)}`}
                      </p>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
