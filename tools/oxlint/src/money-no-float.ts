import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

type Candidate = { node: ESTree.Node; what: string };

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
        if (node.source.value === 'big.js') importsBig = true;
      },
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'Identifier' && (callee.name === 'parseFloat' || callee.name === 'Number')) {
          candidates.push({ node, what: `${callee.name}()` });
        } else if (
          callee.type === 'MemberExpression' &&
          !callee.computed &&
          callee.object.type === 'Identifier' &&
          callee.object.name === 'Number' &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'parseFloat'
        ) {
          candidates.push({ node, what: 'Number.parseFloat()' });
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
