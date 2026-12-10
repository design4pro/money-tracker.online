import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionTemplateDto } from '@mt/shared';

/** The fields of the transaction form, as the user left them. `amount` is the text typed, trimmed. */
export interface TransactionFormValues {
  accountId: string;
  type: 'income' | 'expense';
  amount: string;
  date: string;
  categoryId: string | null;
  payeeId: string | null;
  note: string | null;
  tagIds: string[];
}

/** What the form offers to pick from. */
export interface FormChoices {
  accounts: AccountDto[];
  categories: CategoryDto[];
  payees: PayeeDto[];
  tags: TagDto[];
}

/** Reads the transaction form's fields; an empty category, payee or note is null. */
export function readTransactionForm(data: FormData): TransactionFormValues {
  return {
    accountId: String(data.get('accountId')),
    type: String(data.get('type')) === 'income' ? 'income' : 'expense',
    amount: String(data.get('amount')).trim(),
    date: String(data.get('date')),
    categoryId: String(data.get('categoryId') ?? '') || null,
    payeeId: String(data.get('payeeId') ?? '') || null,
    note: String(data.get('note') ?? '').trim() || null,
    tagIds: data.getAll('tagId').map(String),
  };
}

/**
 * The form values a template fills: only what the form offers. An archived or missing category, a missing payee or tag
 * is left empty. A template whose account is not offered keeps the form's account (`base`) and leaves the amount
 * empty, because the amount belongs to the other account's currency. The date is `base.date`: a template has none.
 */
export function templateToFormValues(
  template: TransactionTemplateDto,
  choices: FormChoices,
  base: { accountId: string; date: string },
): TransactionFormValues {
  const offered = template.accountId !== null && choices.accounts.some((account) => account.id === template.accountId);
  const category = choices.categories.find((c) => c.id === template.categoryId);
  return {
    accountId: offered && template.accountId ? template.accountId : base.accountId,
    type: template.type,
    amount: offered ? (template.amount ?? '') : '',
    date: base.date,
    categoryId: category && category.type === 'custom' && !category.archived ? category.id : null,
    payeeId: choices.payees.some((payee) => payee.id === template.payeeId) ? template.payeeId : null,
    note: template.note,
    tagIds: template.tagIds.filter((id) => choices.tags.some((tag) => tag.id === id)),
  };
}

/** The template fields for the API: the amount as typed (the API normalizes it), null for every empty field. */
export function formToTemplateBody(values: TransactionFormValues) {
  return {
    type: values.type,
    accountId: values.accountId || null,
    amount: values.amount.trim() || null,
    categoryId: values.categoryId,
    payeeId: values.payeeId,
    note: values.note,
    tagIds: values.tagIds,
  };
}
