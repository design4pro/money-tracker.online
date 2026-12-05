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
    // Member calls that only look like conversions.
    `${BIG}const n = obj.parseFloat(a); const m = obj.Number(a);`,
    // Integer parsing and Number statics are not float money conversions.
    `${BIG}const n = parseInt(a, 10); const m = Number.parseInt(a, 10); const k = Number.isNaN(a);`,
    // Binary plus and other unary operators.
    `${BIG}const s = a + b - -c; const t = !a; const u = ~a;`,
    // A string literal that mentions the call.
    `${BIG}const s = 'Number(a) parseFloat(a) +a';`,
    // big.js is only mentioned in a comment.
    "// import Big from 'big.js';\nconst n = Number(a);",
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
    {
      // The local name does not matter, only the module.
      code: "import Money from 'big.js';\nNumber(a);",
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      code: "import { Big as B } from 'big.js';\nNumber(a);",
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      code: "import * as BigNs from 'big.js';\nparseFloat(a);",
      errors: [{ messageId: 'float', data: { what: 'parseFloat()' } }],
    },
    {
      code: "import Big, { type BigSource } from 'big.js';\nNumber(a);",
      filename: 'a.ts',
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      code: `${BIG}const s = \`total: \${+a}\`;`,
      errors: [{ messageId: 'float', data: { what: 'unary +' } }],
    },
    {
      code: `${BIG}const el = <b>{+a}</b>;`,
      filename: 'a.tsx',
      errors: [{ messageId: 'float', data: { what: 'unary +' } }],
    },
    {
      code: `${BIG}const el = <b value={Number(a)} />;`,
      filename: 'a.tsx',
      errors: [{ messageId: 'float', data: { what: 'Number()' } }],
    },
    {
      // Nested: both the inner and the outer conversion are reported.
      code: `${BIG}const n = Number(parseFloat(a));`,
      errors: [
        { messageId: 'float', data: { what: 'Number()' } },
        { messageId: 'float', data: { what: 'parseFloat()' } },
      ],
    },
    {
      // Unary plus on a conversion result is a second hit.
      code: `${BIG}const n = +Number(a);`,
      errors: [
        { messageId: 'float', data: { what: 'unary +' } },
        { messageId: 'float', data: { what: 'Number()' } },
      ],
    },
    // Global object access and the Number constructor.
    { code: `${BIG}globalThis.parseFloat(a);`, errors: [{ messageId: 'float' }] },
    { code: `${BIG}window.parseFloat(a);`, errors: [{ messageId: 'float' }] },
    { code: `${BIG}globalThis.Number(a);`, errors: [{ messageId: 'float' }] },
    { code: `${BIG}new Number(a);`, errors: [{ messageId: 'float' }] },
    // big.js loaded without a static import.
    { code: "const Big = require('big.js');\nNumber(a);", errors: [{ messageId: 'float' }] },
    { code: "const { default: Big } = await import('big.js');\nNumber(a);", errors: [{ messageId: 'float' }] },
    { code: "import Big = require('big.js');\nNumber(a);", filename: 'a.ts', errors: [{ messageId: 'float' }] },
  ],
});
