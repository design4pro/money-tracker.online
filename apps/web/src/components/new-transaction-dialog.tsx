import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { TemplatesMenu } from '~/components/templates-menu';
import { focusAmountOnOpen, TransactionForm } from '~/components/transaction-form';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { ApiError, apiSend } from '~/lib/api-client';
import { localToday } from '~/lib/local-date';
import {
  formToTemplateBody,
  readTransactionForm,
  templateToFormValues,
  type TransactionFormValues,
} from '~/lib/transaction-templates';

import type { AccountDto, CategoryDto, CurrencyDto, PayeeDto, TagDto, TransactionTemplateDto } from '@mt/shared';

/** What the form needs to offer its choices. The app shell loads it once for every page. */
export interface NewTransactionData {
  accounts: AccountDto[];
  categories: CategoryDto[];
  tags: TagDto[];
  payees: PayeeDto[];
  currencies: CurrencyDto[];
  /** Saved field values the dialog's Templates menu offers, by name. */
  templates: TransactionTemplateDto[];
}

const NewTransactionContext = createContext<() => void>(() => {});

/** Opens the "New transaction" dialog from anywhere inside the provider, without leaving the page. */
export const useNewTransaction = () => useContext(NewTransactionContext);

/**
 * Hosts the add-transaction dialog once for the whole app shell, so every page can open it: the header's
 * "New transaction" and the Transactions page's "Add transaction" both call `useNewTransaction()`.
 * On the Transactions page of one account, the form starts on that account. The dialog opens on the amount, and on
 * close focus goes back to the button that opened it (`FormDialog`). Saving reloads the current page's data.
 * Picking a template replaces the whole form (the date stays today) by remounting it with the template's values;
 * "Save as template…" and `Update "{name}"` write the form's current values to a template and leave the form as it is.
 */
export function NewTransactionProvider({
  accounts,
  categories,
  tags,
  payees,
  currencies,
  templates,
  children,
}: NewTransactionData & { children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const formRef = useRef<HTMLFormElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [initial, setInitial] = useState<TransactionFormValues>();
  const [formKey, setFormKey] = useState(0);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [menuError, setMenuError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const applied = templates.find((template) => template.id === appliedId);
  const close = () => {
    setOpen(false);
    setNaming(false);
    setInitial(undefined);
    setAppliedId(null);
    setStatus('');
    setMenuError(null);
  };

  function apply(template: TransactionTemplateDto) {
    const current = formRef.current ? readTransactionForm(new FormData(formRef.current)) : undefined;
    setInitial(
      templateToFormValues(
        template,
        { accounts, categories, payees, tags },
        { accountId: current?.accountId ?? accounts[0]!.id, date: localToday() },
      ),
    );
    setAppliedId(template.id);
    setFormKey((key) => key + 1);
    setStatus(`Template "${template.name}" applied.`);
    setMenuError(null);
  }

  function currentValues() {
    return readTransactionForm(new FormData(formRef.current!));
  }

  async function update(template: TransactionTemplateDto) {
    setMenuError(null);
    try {
      await apiSend('PATCH', `/api/transaction-templates/${template.id}`, formToTemplateBody(currentValues()));
      setStatus(`Template "${template.name}" updated.`);
      await router.invalidate({ sync: true });
    } catch (e) {
      setMenuError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }

  async function saveAsNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    setNameError(null);
    setPending(true);
    try {
      const created = await apiSend<TransactionTemplateDto>('POST', '/api/transaction-templates', {
        name,
        ...formToTemplateBody(currentValues()),
      });
      setAppliedId(created.id);
      setStatus(`Template "${created.name}" saved.`);
      setNaming(false);
      await router.invalidate({ sync: true });
    } catch (e) {
      setNameError(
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
  const viewedAccountId = useRouterState({
    select: (state) => {
      if (state.location.pathname !== '/transactions') return undefined;
      const { accountId } = state.location.search as { accountId?: unknown };
      return typeof accountId === 'string' ? accountId : undefined;
    },
  });

  return (
    <NewTransactionContext.Provider value={show}>
      {children}
      <FormDialog
        open={open}
        onClose={close}
        title="New transaction"
        wide
        onOpenAutoFocus={accounts.length > 0 ? focusAmountOnOpen : undefined}
      >
        {accounts.length === 0 ? (
          <p className="text-muted-foreground">
            Add an account first to record transactions.{' '}
            <Link to="/accounts" onClick={close} className="text-link underline underline-offset-4">
              Go to accounts
            </Link>
          </p>
        ) : (
          <>
            <TemplatesMenu
              templates={templates}
              applied={applied}
              status={status}
              triggerRef={menuButton}
              onApply={apply}
              // The form now holds the template's values: the amount is what the user changes next.
              onApplied={() => formRef.current?.querySelector<HTMLElement>('[name="amount"]')?.focus()}
              onSave={() => {
                setNameError(null);
                setNaming(true);
              }}
              onUpdate={(template) => void update(template)}
            />
            <FormError message={menuError} />
            <TransactionForm
              key={formKey}
              initial={initial}
              formRef={formRef}
              bare
              accounts={accounts}
              categories={categories}
              tags={tags}
              payees={payees}
              currencies={currencies}
              defaultAccountId={viewedAccountId}
              onDone={async () => {
                close();
                await router.invalidate({ sync: true });
              }}
              onCancel={close}
            />
          </>
        )}
      </FormDialog>
      <FormDialog
        open={naming}
        onClose={() => setNaming(false)}
        title="Save as template"
        description="Saves the form's account, type, amount, category, payee, note and tags. The date is not saved."
        returnFocus={menuButton}
      >
        <form onSubmit={saveAsNew} className="grid gap-4">
          <Field>
            <FieldLabel htmlFor="template-name">Name</FieldLabel>
            <Input id="template-name" name="name" required maxLength={100} autoComplete="off" />
          </Field>
          <FormError message={nameError} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              Save template
            </Button>
            <Button type="button" variant="outline" onClick={() => setNaming(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </FormDialog>
    </NewTransactionContext.Provider>
  );
}
