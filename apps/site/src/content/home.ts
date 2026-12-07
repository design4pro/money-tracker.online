/**
 * Copy and links for the home page and the shared footer, kept apart from the markup. Blocks use a small fixed set of shapes, so the same
 * data can later come from EmDash collections without touching the components (see README).
 */
export const links = {
  app: 'https://app.money-tracker.online',
  github: 'https://github.com/design4pro/money-tracker.online',
  deploy: 'https://deploy.workers.cloudflare.com/?url=https://github.com/design4pro/money-tracker.online',
  docs: 'https://github.com/design4pro/money-tracker.online#readme',
  /** The app's sign-in route opened on its sign-up form. */
  signUp: 'https://app.money-tracker.online/login?mode=sign-up',
  /** The app's route that starts a demo account. Linked only when `demoEnabled` (`~/lib/demo`). */
  demo: 'https://app.money-tracker.online/demo',
  license: 'https://github.com/design4pro/money-tracker.online/blob/main/LICENSE',
} as const;

export const hero = {
  title: 'Know where your money goes.',
  lead: 'Track accounts in any currency, plan budgets, and reach your goals. Open source, and yours to host.',
  badges: ['AGPL-3.0', 'Self-hosted'],
};

/** File name of a screenshot in src/assets/screenshots, written by `pnpm -F @mt/site screenshots`. */
export function screenshotFile(name: string, scheme: 'light' | 'dark', size: 'desktop' | 'mobile'): string {
  return `${name}-${scheme}-${size}.webp`;
}

/**
 * Feature sections with a screenshot of the app seeded with the sample data (a fixed day, 31 December 2026). Amounts in
 * the copy follow the app's money format: ISO code first, a minus sign for money going out.
 */
export const showcase: { id: string; title: string; text: string; image: string; alt: string }[] = [
  {
    id: 'own-and-owe',
    title: 'Everything you own and owe.',
    text: 'Accounts in several currencies sit in one list, and on a wide screen in a tree grouped by type. Net worth adds them up in your base currency: a EUR credit card and a PLN wallet count next to USD savings. In the sample ledger, net worth is USD 65,579.45, and the Travel card owes −EUR 719.82.',
    image: 'overview',
    alt: 'The accounts of a sample ledger, with balances in three currencies: Cash wallet PLN 1,061.85, Everyday account USD 36,047.64, Savings USD 28,502.49 and Travel card −EUR 719.82. On a wide screen the dashboard also shows Net worth, USD 65,579.45, beside the account tree grouped into Cash, Current accounts, Credit cards and Savings.',
  },
  {
    id: 'where-it-goes',
    title: 'See where it goes.',
    text: 'Expenses structure splits the month by category, Cash flow sets income against spending, and the Categories watchlist follows the ones you choose over six months. In December 2026 the sample ledger spent USD 3,332.77 and saved 27.8% of its income.',
    image: 'spending',
    alt: 'Expenses structure for December 2026: a ring chart and a category list totalling USD 3,332.77, led by Housing / Rent at USD 1,450.00. On a wide screen it sits next to Cash flow, with income and expense bars for six months, and above Categories watchlist, which lists six categories with a trend line each.',
  },
];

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

/** The MCP server is not built yet (PARITY section 15), so nothing here may say or imply that it works today. */
export const mcp = {
  status: 'Planned',
  title: 'An MCP server for your assistant is planned.',
  text: 'We plan to add a Model Context Protocol (MCP) server so an assistant such as Claude or ChatGPT can work with your data after you approve access. It is not built yet, so nothing connects today.',
};

export const openSource = {
  title: 'Open source. Deploy it in one click.',
  text: 'The code is AGPL-3.0 and runs on your Cloudflare account. You own the data, the database, and the domain.',
  license: 'AGPL-3.0',
  repo: 'design4pro/money-tracker.online',
  command: 'git clone https://github.com/design4pro/money-tracker.online',
};

export const faq: { question: string; answer: string }[] = [
  {
    question: 'How much does it cost?',
    answer:
      'The software is free: it is open source under AGPL-3.0. If you host it yourself, you pay only for what your own Cloudflare account uses.',
  },
  {
    question: 'Where does my data live?',
    answer:
      'Your financial records and sign-in data are stored in one Cloudflare D1 database, shared by everyone who uses the same installation. A Durable Object for each user applies changes to transactions and balances one at a time. When you self-host, both run in your Cloudflare account.',
  },
  {
    question: 'Can I host it myself?',
    answer:
      'Yes. Use the Deploy to Cloudflare button, or clone the repository and deploy it with Wrangler. You need a Cloudflare account.',
  },
  {
    question: 'Does it support several currencies?',
    answer:
      'Yes. Every account keeps its own currency, and amounts are stored as exact decimals, never rounded. Exchange rates are applied only when you view reports.',
  },
  {
    question: 'Can I import and export my data?',
    answer:
      'Yes. You can import transactions from a CSV file (up to 500 rows per file), export them as CSV, and download a full JSON backup of everything. Import from other budgeting apps is not available yet.',
  },
  {
    question: 'How do I delete my account?',
    answer:
      'Download a backup first. Then open Settings, then Import and export, find Delete account and type your email address to confirm. Your account and financial data are removed from the live database at once, and this cannot be undone.',
  },
  {
    question: 'Does it work with Claude or ChatGPT through MCP?',
    answer: 'Not yet. An MCP server is planned, but it is not built, so no assistant can connect to your data today.',
  },
];

export const demo = {
  title: 'Click around a real account',
  text: 'Open a temporary account filled with sample data. No signup needed, and the data resets after 4 hours.',
  action: 'View live demo',
};

export const finalCta = {
  title: 'Start tracking today.',
  text: 'Create a free account in a minute, or read the code and host your own copy.',
};

export const footerColumns = (demoEnabled: boolean): { title: string; links: { label: string; href: string }[] }[] => [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '/#features' },
      { label: 'FAQ', href: '/#faq' },
      { label: 'Open the app', href: links.app },
      ...(demoEnabled ? [{ label: 'Live demo', href: links.demo }] : []),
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
  {
    title: 'Legal',
    links: [
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
    ],
  },
];
