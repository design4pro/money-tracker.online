/**
 * Copy and links for the home page, kept apart from the markup. Blocks use a small fixed set of shapes, so the same
 * data can later come from EmDash collections without touching the components (see README).
 */
export const links = {
  app: 'https://app.money-tracker.online',
  github: 'https://github.com/design4pro/money-tracker.online',
  deploy: 'https://deploy.workers.cloudflare.com/?url=https://github.com/design4pro/money-tracker.online',
  docs: 'https://github.com/design4pro/money-tracker.online#readme',
  /** The app's sign-in route opened on its sign-up form. */
  signUp: 'https://app.money-tracker.online/login?mode=sign-up',
  license: 'https://github.com/design4pro/money-tracker.online/blob/main/LICENSE',
} as const;

export const hero = {
  title: 'Know where your money goes.',
  lead: 'Track accounts in any currency, plan budgets, and reach your goals. Open source, and yours to host.',
  badges: ['AGPL-3.0', 'Self-hosted'],
};

export type IconName = 'globe' | 'wallet' | 'target' | 'repeat';
export const features: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'globe',
    title: 'Multi-currency',
    text: 'Keep accounts in any currency. Amounts stay exact, and rates are applied only for reports.',
  },
  {
    icon: 'wallet',
    title: 'Budgets',
    text: 'Set limits per category and period. See what is left before you spend it.',
  },
  { icon: 'target', title: 'Goals', text: 'Name a target, set a date, and watch your progress month by month.' },
  {
    icon: 'repeat',
    title: 'Recurring payments',
    text: 'List subscriptions and bills once. Know what is due and what it costs per year.',
  },
];

export const mcp = {
  title: 'Ask Claude or ChatGPT about your money.',
  text: 'A built-in MCP server connects your assistant to your own data. You approve access, and you can revoke it at any time.',
  prompt: 'How much did I spend on groceries last month?',
  tool: 'list_transactions',
  args: '{ "category": "Groceries", "period": "last_month" }',
};

export const openSource = {
  title: 'Open source. Deploy it in one click.',
  text: 'The code is AGPL-3.0 and runs on your Cloudflare account. You own the data, the database, and the domain.',
  command: 'git clone https://github.com/design4pro/money-tracker.online',
};

export const finalCta = {
  title: 'Start tracking today.',
  text: 'Create a free account in a minute, or read the code and host your own copy.',
};

export const footerColumns: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '#features' },
      { label: 'Open the app', href: links.app },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Docs', href: links.docs },
      { label: 'GitHub', href: links.github },
      { label: 'Deploy to Cloudflare', href: links.deploy },
    ],
  },
  {
    title: 'Source',
    links: [
      { label: 'Source code', href: links.github },
      { label: 'License AGPL-3.0', href: links.license },
    ],
  },
];
