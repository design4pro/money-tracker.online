import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

// Parentheses, TS `as`, `satisfies` and non-null `!` do not change what the receiver is.
function unwrap(node: ESTree.Expression): ESTree.Expression {
  return node.type === 'ParenthesizedExpression' ||
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSNonNullExpression' ||
    node.type === 'TSTypeAssertion'
    ? unwrap(node.expression)
    : node;
}

// `router`, `x.router` or `useRouter()`.
function isRouter(node: ESTree.Expression): boolean {
  const target = unwrap(node);
  if (target.type === 'Identifier') return target.name === 'router';
  if (target.type === 'MemberExpression') {
    return !target.computed && target.property.type === 'Identifier' && target.property.name === 'router';
  }
  return target.type === 'CallExpression' && target.callee.type === 'Identifier' && target.callee.name === 'useRouter';
}

function isSyncKey(property: ESTree.ObjectExpression['properties'][number]): boolean {
  if (property.type !== 'Property' || property.computed) return false;
  const { key } = property;
  return (key.type === 'Identifier' && key.name === 'sync') || (key.type === 'Literal' && key.value === 'sync');
}

// TanStack Router reloads in the background when the page already has data, so `await router.invalidate()` returns
// before the fresh data is there. Every call states which of the two it means.
export const routerInvalidateSync: CreateOnceRule = {
  meta: {
    type: 'problem',
    messages: {
      missingSync:
        'Pass `{ sync: true }` when code after the await reads or acts on fresh loader data; the router reloads in the background when the page already has data, so a plain `invalidate()` returns early. Pass `{ sync: false }` to state that a background reload is intended.',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        if (callee.property.type !== 'Identifier' || callee.property.name !== 'invalidate') return;
        if (!isRouter(callee.object)) return;
        const options = node.arguments[0];
        // An argument that is not an object literal cannot be read here.
        if (options && (options.type !== 'ObjectExpression' || options.properties.some(isSyncKey))) return;
        context.report({ node, messageId: 'missingSync' });
      },
    };
  },
};
