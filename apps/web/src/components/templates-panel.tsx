import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';

import { categoryPath, type AccountDto, type CategoryDto, type TransactionTemplateDto } from '@mt/shared';

interface Props {
  templates: TransactionTemplateDto[];
  accounts: AccountDto[];
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
}

const NOT_SET = 'Not set';

/**
 * Renames and deletes transaction templates. A template's fields change from the New transaction dialog (`Update`),
 * so this page holds no second editor. Deleting asks first, though no transaction depends on a template.
 */
export function TemplatesPanel({ templates, accounts, categories, onChanged }: Props) {
  const [renaming, setRenaming] = useState<TransactionTemplateDto | null>(null);
  const [confirming, setConfirming] = useState<TransactionTemplateDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(call: () => Promise<unknown>, after: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      after();
      await onChanged();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'A template with this name already exists.'
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming) return;
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    void run(
      () => apiSend('PATCH', `/api/transaction-templates/${renaming.id}`, { name }),
      () => setRenaming(null),
    );
  }

  if (templates.length === 0) {
    return <p className="text-muted-foreground">No templates yet. Save one from the New transaction dialog.</p>;
  }

  return (
    <>
      <FormDialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename template"
        description={renaming ? `Give "${renaming.name}" a new name.` : undefined}
      >
        <form key={renaming?.id} onSubmit={handleRename} className="grid gap-4">
          <Field>
            <FieldLabel htmlFor="rename-template">Name</FieldLabel>
            <Input
              id="rename-template"
              name="name"
              required
              maxLength={100}
              autoComplete="off"
              defaultValue={renaming?.name ?? ''}
            />
          </Field>
          <FormError message={renaming ? error : null} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              Rename template
            </Button>
            <Button type="button" variant="outline" onClick={() => setRenaming(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={confirming !== null}
        title={`Delete template "${confirming?.name ?? ''}"?`}
        confirmLabel="Delete template"
        pending={pending}
        error={confirming ? error : null}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirming) return;
          void run(
            () => apiSend('DELETE', `/api/transaction-templates/${confirming.id}`),
            () => setConfirming(null),
          );
        }}
      >
        <p>Transactions made from it stay as they are.</p>
      </ConfirmDialog>

      <Table aria-label="Transaction templates" className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col" className="max-sm:hidden">
              Account
            </TableHead>
            <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
              Amount
            </TableHead>
            <TableHead scope="col" className="max-md:hidden">
              Category
            </TableHead>
            <TableHead scope="col" className="w-22">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {templates.map((template) => {
            const account = accounts.find((a) => a.id === template.accountId);
            const category = categories.find((c) => c.id === template.categoryId);
            const categoryName = category ? categoryPath(category.id, categories) : null;
            return (
              <TableRow key={template.id}>
                <TableCell className="truncate font-medium" title={template.name}>
                  {template.name}
                  {/* Below 640px the account moves under the name, below 768px the category too. */}
                  <span className="block truncate text-caption font-normal text-muted-foreground sm:hidden">
                    {account?.name ?? NOT_SET}
                  </span>
                  {categoryName && (
                    <span className="block truncate text-caption font-normal text-muted-foreground md:hidden">
                      {categoryName}
                    </span>
                  )}
                </TableCell>
                <TableCell className="truncate text-muted-foreground max-sm:hidden" title={account?.name}>
                  {account?.name ?? NOT_SET}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {template.amount !== null && account ? (
                    <Money amount={template.amount} currency={account.currencyCode} exact fit={AMOUNT_BOX} />
                  ) : (
                    <span className="text-muted-foreground">{NOT_SET}</span>
                  )}
                </TableCell>
                <TableCell className="truncate text-muted-foreground max-md:hidden" title={categoryName ?? undefined}>
                  {categoryName ?? NOT_SET}
                </TableCell>
                <TableCell className="py-1">
                  <RowActions
                    name={`template ${template.name}`}
                    primary={{
                      label: 'Rename',
                      icon: Pencil,
                      onSelect: () => {
                        setError(null);
                        setRenaming(template);
                      },
                    }}
                    items={[
                      {
                        label: 'Delete',
                        icon: Trash2,
                        destructive: true,
                        onSelect: () => {
                          setError(null);
                          setConfirming(template);
                        },
                      },
                    ]}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
