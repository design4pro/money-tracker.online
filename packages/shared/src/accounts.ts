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
