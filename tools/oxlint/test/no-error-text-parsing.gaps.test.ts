import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['no-error-text-parsing']!;

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

// Cases the lesson implementer/api-error-codes covers (branching on the API's English text) but the rule may not catch.
// Gaps the README already lists as by design (computed access, String(e.message), renamed message) are not repeated here.
tester.run('no-error-text-parsing gaps', rule, {
  valid: [],
  invalid: [
    { code: "if (e.message === 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message !== 'No rate') go();", errors: [{ messageId: 'errorText' }] },
    { code: "switch (e.message) { case 'No rate': go(); }", errors: [{ messageId: 'errorText' }] },
    { code: "if (e.message.indexOf('rate') >= 0) go();", errors: [{ messageId: 'errorText' }] },
    { code: "(e.message as string).includes('x');", filename: 'a.ts', errors: [{ messageId: 'errorText' }] },
  ],
});
