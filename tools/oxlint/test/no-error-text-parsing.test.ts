import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['no-error-text-parsing']!;

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

tester.run('no-error-text-parsing', rule, {
  valid: [
    'setError(e.message);',
    "const t = e.message ?? 'Something went wrong';",
    'const t = `Failed: ${e.message}`;',
    "if (e.code === 'missing_rate') go();",
    "text.includes('x');",
    "name.replace('a', 'b');",
    // Computed access is a documented gap.
    "e['message'].includes('x');",
    'if (message.length > 0) go();',
    'const upper = e.message.toUpperCase();',
    // Display, length and other non-branching uses of the text.
    'const short = e.message.slice(0, 80);',
    'const n = e.message.length;',
    "const parts = e.message.split(': ');",
    // Receiver is not message text.
    "new RegExp('x').test(value);",
    'String(value).match(/x/);',
    'e.code.includes(x);',
    'e.messages.includes(x);',
    "e.message.foo.includes('x');",
    // A `.message` as an argument to a method outside the list.
    'list.push(e.message);',
    'console.log(e.message.includes);',
    // Presence checks and other operators are not wording checks.
    'if (e.message === undefined) go();',
    'if (e.message !== null) go();',
    "if (typeof e.message === 'string') go();",
    'if (e.message.length > 0) go();',
    "if (e.code === 'x') go();",
    "switch (e.code) { case 'x': go(); }",
  ],
  invalid: [
    {
      code: "e.message.includes('rate');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: '/no rate/.test(e.message);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: '/^no (\\S+)/.exec(message);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "e.message.toLowerCase().startsWith('no');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'error?.message.match(/x/);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'new RegExp(e.message);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'RegExp(e.message);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "['a', 'b'].includes(e.message);",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "message.trim().endsWith('x');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "e.message.replaceAll('a', 'b');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'e.message.search(/x/);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'e.message.matchAll(/x/g);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "e.message.toLowerCase().includes('rate');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "e.message.trim().toUpperCase().includes('RATE');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "const { message } = e;\nif (message.includes('rate')) go();",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'if (/rate/i.test(message)) go();',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "new RegExp('rate').test(e.message);",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "if (err?.message?.includes('rate')) go();",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: 'const m = e.message.match(/(\\w+)/);',
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "const x = e.message.replace(/x/, 'y');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "const ok = e instanceof Error && e.message.startsWith('No rate');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      code: "const ok = e.response.data.message.includes('rate');",
      errors: [{ messageId: 'errorText' }],
    },
    {
      // Two checks in one expression are two reports.
      code: "e.message.includes('a') || e.message.includes('b');",
      errors: [{ messageId: 'errorText' }, { messageId: 'errorText' }],
    },
    // Comparisons, switch, indexOf and TS wrappers.
    { code: "if (e.message === 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "if ('No rate' === e.message) go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message !== 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message == 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message != 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message.toLowerCase() === 'no rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "switch (e.message) { case 'No rate': go(); }", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message.indexOf('rate') >= 0) go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message.lastIndexOf('rate') >= 0) go();", errors: [{ messageId: 'errorText' }] },
    { code: "(e.message as string).includes('x');", filename: 'a.ts', errors: [{ messageId: 'errorText' }] },
    { code: "e.message!.includes('x');", filename: 'a.ts', errors: [{ messageId: 'errorText' }] },
    { code: "((e.message)).includes('x');", errors: [{ messageId: 'errorText' }] },
    { code: "if ((e.message as string) === 'x') go();", filename: 'a.ts', errors: [{ messageId: 'errorText' }] },
  ],
});
