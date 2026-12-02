import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Select } from '~/components/ui/select';
import { apiSend } from '~/lib/api-client';

import {
  categoryPath,
  orderTree,
  type AccountDto,
  type CategoryDto,
  type PayeeDto,
  type TagDto,
  type TransactionDto,
} from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  /** Tags that can be put on the transaction; the field is hidden without any. */
  tags?: TagDto[];
  /** Payees that can be set on the transaction; the field is hidden without any. */
  payees?: PayeeDto[];
  /** When set the form edits this transaction; its account cannot change. */
  transaction?: TransactionDto;
  /** Account preselected in create mode. */
  defaultAccountId?: string;
  onDone: () => void | Promise<void>;
  onCancel?: () => void;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

const today = () => new Date().toISOString().slice(0, 10);

export function TransactionForm({
  accounts,
  categories,
  tags = [],
  payees = [],
  transaction,
  defaultAccountId,
  onDone,
  onCancel,
}: Props) {
  const id = useId();
  const editing = transaction !== undefined;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const amountField = useRef<HTMLInputElement>(null);
  const [selectedAccountId, setSelectedAccountId] = useState(
    transaction?.accountId ?? defaultAccountId ?? accounts[0]?.id,
  );

  // The edit form appears on demand, so focus moves into it (WCAG 2.4.3).
  useEffect(() => {
    if (editing) amountField.current?.focus();
  }, [editing]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const date = String(data.get('date'));
    const categoryId = String(data.get('categoryId')) || null;
    const accountId = String(data.get('accountId'));
    const tagIds = data.getAll('tagId').map(String);
    const payeeId = String(data.get('payeeId') ?? '') || null;
    const fields = {
      type: String(data.get('type')),
      amount: String(data.get('amount')).trim(),
      note: String(data.get('note')).trim() || null,
    };
    setError(null);
    setPending(true);
    try {
      if (transaction) {
        // Only changed fields are sent, so an edit that keeps the date keeps the exact time of day too.
        const changed: Record<string, unknown> = {};
        if (fields.type !== transaction.type) changed.type = fields.type;
        if (fields.amount !== transaction.amount) changed.amount = fields.amount;
        if (fields.note !== transaction.note) changed.note = fields.note;
        if (accountId !== transaction.accountId) changed.accountId = accountId;
        if (categoryId !== transaction.categoryId) changed.categoryId = categoryId;
        if (date !== transaction.time.slice(0, 10)) changed.time = `${date}T12:00:00.000Z`;
        if (Object.keys(changed).length > 0) await apiSend('PATCH', `/api/transactions/${transaction.id}`, changed);
        if (payees.length > 0 && payeeId !== transaction.payeeId) {
          await apiSend('PUT', `/api/transactions/${transaction.id}/payee`, { payeeId });
        }
        if (tags.length > 0 && !sameIds(tagIds, transaction.tagIds)) {
          await apiSend('PUT', `/api/transactions/${transaction.id}/tags`, { tagIds });
        }
      } else {
        const created = await apiSend<{ id: string }>('POST', '/api/transactions', {
          accountId,
          ...fields,
          categoryId,
          time: `${date}T12:00:00.000Z`,
        });
        if (payeeId) await apiSend('PUT', `/api/transactions/${created.id}/payee`, { payeeId });
        if (tagIds.length > 0) await apiSend('PUT', `/api/transactions/${created.id}/tags`, { tagIds });
        form.reset();
        setSelectedAccountId(defaultAccountId ?? accounts[0]?.id);
      }
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  // Archived categories cannot be picked for new entries, but the one already on the transaction stays selectable.
  const selectable = categories.filter((c) => c.type === 'custom' && (!c.archived || c.id === transaction?.categoryId));
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);
  // The parts of a split add up to the amount, so the amount is fixed until the split is removed.
  const divided = editing && transaction.splits.length > 0;
  const currencyChanged =
    editing && selectedAccount !== undefined && selectedAccount.currencyCode !== transaction.currencyCode;

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-lg">{editing ? 'Edit transaction' : 'Add transaction'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-account`}>Account</Label>
            <Select
              id={`${id}-account`}
              name="accountId"
              value={selectedAccountId}
              onChange={(event) => setSelectedAccountId(event.target.value)}
              required
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
            {currencyChanged && (
              <p className="text-sm text-muted-foreground">
                This account uses {selectedAccount?.currencyCode}. Enter the amount in that currency.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-type`}>Type</Label>
            <Select id={`${id}-type`} name="type" defaultValue={transaction?.type ?? 'expense'}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-amount`}>Amount</Label>
            <Input
              id={`${id}-amount`}
              name="amount"
              inputMode="decimal"
              required
              defaultValue={transaction?.amount}
              readOnly={divided}
              aria-describedby={divided ? `${id}-amount-hint` : undefined}
              ref={amountField}
            />
            {divided && (
              <p id={`${id}-amount-hint`} className="text-sm text-muted-foreground">
                Remove the split to change the amount.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-date`}>Date</Label>
            <Input
              id={`${id}-date`}
              name="date"
              type="date"
              required
              defaultValue={transaction?.time.slice(0, 10) ?? today()}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-category`}>Category</Label>
            <Select id={`${id}-category`} name="categoryId" defaultValue={transaction?.categoryId ?? ''}>
              <option value="">No category</option>
              {selectable.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryPath(category.id, categories)}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-note`}>Note</Label>
            <Input id={`${id}-note`} name="note" maxLength={2048} defaultValue={transaction?.note ?? ''} />
          </div>
          {payees.length > 0 && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-payee`}>Payee</Label>
              <Select id={`${id}-payee`} name="payeeId" defaultValue={transaction?.payeeId ?? ''}>
                <option value="">No payee</option>
                {payees.map((payee) => (
                  <option key={payee.id} value={payee.id}>
                    {payee.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {tags.length > 0 && (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2 lg:col-span-6">
              <legend className="mb-1 text-sm font-medium">Tags</legend>
              {tags.map((tag) => (
                <label key={tag.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="tagId"
                    value={tag.id}
                    defaultChecked={transaction?.tagIds.includes(tag.id) ?? false}
                  />
                  {tag.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="grid gap-4 sm:col-span-2 lg:col-span-6">
            <FormError message={error} />
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {editing ? 'Save changes' : 'Add transaction'}
              </Button>
              {onCancel && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
