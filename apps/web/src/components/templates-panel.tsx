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
 * List pattern (DESIGN.md, Tables): below a 48rem container each template has two lines. The name has the first line,
 * with the "..." button at its end; the second holds the account and category in caption style beside the amount in
 * an 11rem box.
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_11rem] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';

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

      <div className="@container">
        <Table aria-label="Transaction templates" className="table-fixed @max-3xl:block">
          <TableHeader className="@max-3xl:hidden">
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col" className="w-40">
                Account
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                Amount
              </TableHead>
              <TableHead scope="col" className="w-44">
                Category
              </TableHead>
              <TableHead scope="col" className="w-22">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-3xl:block">
            {templates.map((template) => {
              const account = accounts.find((a) => a.id === template.accountId);
              const category = categories.find((c) => c.id === template.categoryId);
              const categoryName = category ? categoryPath(category.id, categories) : null;
              return (
                <TableRow key={template.id} className={LIST_ROW}>
                  <TableCell className="font-medium @max-3xl:col-span-2 @max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:p-0 @max-3xl:pr-11 @max-3xl:pointer-coarse:pr-14">
                    <span className="block truncate" title={template.name}>
                      {template.name}
                    </span>
                  </TableCell>
                  <TableCell
                    className="truncate text-muted-foreground @max-3xl:col-start-1 @max-3xl:row-start-2 @max-3xl:self-baseline @max-3xl:p-0 @max-3xl:text-caption"
                    title={account?.name}
                  >
                    {account?.name ?? NOT_SET}
                    {/* The category joins the account's line in the list; the table has a column for it. */}
                    {categoryName && <span className="hidden @max-3xl:inline"> · {categoryName}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums @max-3xl:col-start-2 @max-3xl:row-start-2 @max-3xl:self-baseline @max-3xl:p-0">
                    {template.amount !== null && account ? (
                      <Money amount={template.amount} currency={account.currencyCode} exact fit={AMOUNT_BOX} />
                    ) : (
                      <span className="text-muted-foreground">{NOT_SET}</span>
                    )}
                  </TableCell>
                  <TableCell
                    className="truncate text-muted-foreground @max-3xl:hidden"
                    title={categoryName ?? undefined}
                  >
                    {categoryName ?? NOT_SET}
                  </TableCell>
                  <TableCell className="py-1 @max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:justify-self-end @max-3xl:p-0">
                    <RowActions
                      name={`template ${template.name}`}
                      collapse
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
      </div>
    </>
  );
}
