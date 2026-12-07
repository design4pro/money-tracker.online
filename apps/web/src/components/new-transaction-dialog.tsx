import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { focusAmountOnOpen, TransactionForm } from '~/components/transaction-form';

import type { AccountDto, CategoryDto, PayeeDto, TagDto } from '@mt/shared';

/** What the form needs to offer its choices. The app shell loads it once for every page. */
export interface NewTransactionData {
  accounts: AccountDto[];
  categories: CategoryDto[];
  tags: TagDto[];
  payees: PayeeDto[];
}

const NewTransactionContext = createContext<() => void>(() => {});

/** Opens the "New transaction" dialog from anywhere inside the provider, without leaving the page. */
export const useNewTransaction = () => useContext(NewTransactionContext);

/**
 * Hosts the add-transaction dialog once for the whole app shell, so every page can open it: the header's
 * "New transaction" and the Transactions page's "Add transaction" both call `useNewTransaction()`.
 * On the Transactions page of one account, the form starts on that account. The dialog opens on the amount, and on
 * close focus goes back to the button that opened it (`FormDialog`). Saving reloads the current page's data.
 */
export function NewTransactionProvider({
  accounts,
  categories,
  tags,
  payees,
  children,
}: NewTransactionData & { children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const close = () => setOpen(false);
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
          <TransactionForm
            bare
            accounts={accounts}
            categories={categories}
            tags={tags}
            payees={payees}
            defaultAccountId={viewedAccountId}
            onDone={async () => {
              close();
              await router.invalidate({ sync: true });
            }}
            onCancel={close}
          />
        )}
      </FormDialog>
    </NewTransactionContext.Provider>
  );
}
