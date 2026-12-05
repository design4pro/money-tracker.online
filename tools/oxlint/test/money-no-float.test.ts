import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['money-no-float']!;
const BIG = "import Big from 'big.js';\n";

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

tester.run('money-no-float', rule, {
  valid: [
    // Files without a big.js import are not money code.
    'const n = parseFloat(a);',
    'const n = Number(a); const m = +a;',
    // Big's own API.
    `${BIG}const t = new Big(a).toFixed(2);`,
    `${BIG}const n = new Big(a).toNumber();`,
    // Number members that are not conversions.
    `${BIG}const ok = Number.isFinite(a);`,
    `${BIG}const max = Number.MAX_SAFE_INTEGER;`,
    // Other operators.
    `${BIG}let i = 0; i++; i += 1; const s = a + b; const neg = -a;`,
    // A reference, not a call (documented gap).
    `${BIG}const xs = a.map(Number);`,
    // Another package named like big.js.
    "import Big from 'big.js-utils';\nconst n = Number(a);",
  ],
  invalid: [
    {
      code: `${BIG}parseFloat(a);`,
      errors: [{ messageId: 'float', data: { what: 'parseFloat()' } }],
    },
    {
      code: `${BIG}Number(a);`,
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      code: `${BIG}Number.parseFloat(a);`,
      errors: [{ messageId: 'float', data: { what: 'Number.parseFloat()' } }],
    },
    {
      code: `${BIG}const n = +a;`,
      errors: [{ messageId: 'float', data: { what: 'unary +' } }],
    },
    {
      code: "import type { Big } from 'big.js';\nNumber(a);",
      filename: 'a.ts',
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      // Two hits on one line are two errors.
      code: `${BIG}const x = [Number(a), Number(b)];`,
      errors: [
        { messageId: 'float', data: { what: 'Number()' } },
        { messageId: 'float', data: { what: 'Number()' } },
      ],
    },
    {
      // The big.js import may come after the use.
      code: "const n = Number(a);\nimport Big from 'big.js';",
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
  ],
});
