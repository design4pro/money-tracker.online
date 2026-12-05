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
  ],
});
