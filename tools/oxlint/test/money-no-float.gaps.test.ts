import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['money-no-float']!;
const BIG = "import Big from 'big.js';\n";

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

// Cases the lesson (CLAUDE.md money: never JS floats) covers but the rule may not catch.
tester.run('money-no-float gaps', rule, {
  valid: [],
  invalid: [
    { code: `${BIG}globalThis.parseFloat(a);`, errors: [{ messageId: 'float' }] },
    { code: `${BIG}new Number(a);`, errors: [{ messageId: 'float' }] },
    { code: "const Big = require('big.js');\nNumber(a);", errors: [{ messageId: 'float' }] },
    { code: "const { default: Big } = await import('big.js');\nNumber(a);", errors: [{ messageId: 'float' }] },
    { code: "import Big = require('big.js');\nNumber(a);", filename: 'a.ts', errors: [{ messageId: 'float' }] },
  ],
});
