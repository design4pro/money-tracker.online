import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

type Candidate = { node: ESTree.Node; what: string };

const FLOAT_GLOBALS = new Set(['parseFloat', 'Number']);
const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self']);
const BIG = 'big.js';

function isBigSource(node: ESTree.Node | null | undefined): boolean {
  return node?.type === 'Literal' && node.value === BIG;
}

// Money is TEXT decimals handled with big.js (CLAUDE.md). In a file that imports big.js, a float conversion is a
// likely money bug; a value that is not money gets a line disable that says so.
export const moneyNoFloat: CreateOnceRule = {
  meta: {
    type: 'problem',
    messages: {
      float:
        'Money is TEXT decimals handled with big.js; {{what}} turns it into a float. Use Big, or disable this line with a reason if the value is not money.',
    },
    schema: [],
  },
  createOnce(context) {
    let candidates: Candidate[] = [];
    let importsBig = false;

    return {
      before() {
        candidates = [];
        importsBig = false;
      },
      ImportDeclaration(node) {
        if (node.source.value === BIG) importsBig = true;
      },
      // `import('big.js')`
      ImportExpression(node) {
        if (isBigSource(node.source)) importsBig = true;
      },
      // `import Big = require('big.js')`
      TSImportEqualsDeclaration(node) {
        const ref = node.moduleReference;
        if (ref.type === 'TSExternalModuleReference' && isBigSource(ref.expression)) importsBig = true;
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'Number') {
          candidates.push({ node, what: 'new Number()' });
        }
      },
      CallExpression(node) {
        const { callee } = node;
        // `require('big.js')`
        if (callee.type === 'Identifier' && callee.name === 'require' && isBigSource(node.arguments[0])) {
          importsBig = true;
        } else if (callee.type === 'Identifier' && FLOAT_GLOBALS.has(callee.name)) {
          candidates.push({ node, what: `${callee.name}()` });
        } else if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
          const { object, property } = callee;
          if (object.type !== 'Identifier') return;
          if (object.name === 'Number' && property.name === 'parseFloat') {
            candidates.push({ node, what: 'Number.parseFloat()' });
          } else if (GLOBAL_OBJECTS.has(object.name) && FLOAT_GLOBALS.has(property.name)) {
            candidates.push({ node, what: `${object.name}.${property.name}()` });
          }
        }
      },
      UnaryExpression(node) {
        if (node.operator === '+') candidates.push({ node, what: 'unary +' });
      },
      'Program:exit'() {
        if (!importsBig) return;
        for (const { node, what } of candidates) {
          context.report({ node, messageId: 'float', data: { what } });
        }
      },
    };
  },
};
