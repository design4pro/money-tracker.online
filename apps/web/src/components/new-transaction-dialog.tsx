import { useRouter } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { focusAmountOnOpen, TransactionForm } from '~/components/transaction-form';
import { Dialog, DialogContent, DialogTitle } from '~/components/ui/dialog';

import type { AccountDto, CategoryDto, PayeeDto, TagDto } from '@mt/shared';

const NewTransactionContext = createContext<() => void>(() => {});

/** Opens the "New transaction" dialog from anywhere inside the provider. */
export const useNewTransaction = () => useContext(NewTransactionContext);

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  tags: TagDto[];
  payees: PayeeDto[];
  children: ReactNode;
}

/** Hosts the add-transaction dialog once for the whole app shell, so every page can open it. */
export function NewTransactionProvider({ accounts, categories, tags, payees, children }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const done = useMemo(
    () => async () => {
      setOpen(false);
      await router.invalidate();
    },
    [router],
  );

  return (
    <NewTransactionContext.Provider value={show}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-3xl" onOpenAutoFocus={focusAmountOnOpen}>
          <DialogTitle>New transaction</DialogTitle>
          {accounts.length === 0 ? (
            <p className="text-muted-foreground">Add an account first to record transactions.</p>
          ) : (
            <TransactionForm
              bare
              accounts={accounts}
              categories={categories}
              tags={tags}
              payees={payees}
              onDone={done}
              onCancel={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </NewTransactionContext.Provider>
  );
}
