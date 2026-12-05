/** Kinds of account; the API validates against this list and the web app offers it in forms. */
export const ACCOUNT_CATEGORIES = [
  'general',
  'cash',
  'current-account',
  'credit-card',
  'saving',
  'bonus',
  'insurance',
  'investment',
  'loan',
  'overdraft',
  'crypto',
  'vehicle',
] as const;

export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

/** One account's type, for forms and tables. */
export const ACCOUNT_CATEGORY_LABELS: Record<AccountCategory, string> = {
  general: 'General',
  cash: 'Cash',
  'current-account': 'Current account',
  'credit-card': 'Credit card',
  saving: 'Savings',
  bonus: 'Bonus',
  insurance: 'Insurance',
  investment: 'Investment',
  loan: 'Loan',
  overdraft: 'Overdraft',
  crypto: 'Crypto',
  vehicle: 'Vehicle',
};

/** A group of accounts of one type, as the sidebar heads it. */
export const ACCOUNT_CATEGORY_GROUP_LABELS: Record<AccountCategory, string> = {
  general: 'General',
  cash: 'Cash',
  'current-account': 'Current accounts',
  'credit-card': 'Credit cards',
  saving: 'Savings',
  bonus: 'Bonus',
  insurance: 'Insurance',
  investment: 'Investments',
  loan: 'Loans',
  overdraft: 'Overdrafts',
  crypto: 'Crypto',
  vehicle: 'Vehicles',
};
