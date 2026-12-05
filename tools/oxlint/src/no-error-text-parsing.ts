import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

const TEXT_METHODS = new Set([
  'includes',
  'match',
  'matchAll',
  'test',
  'exec',
  'search',
  'startsWith',
  'endsWith',
  'replace',
  'replaceAll',
]);
const NORMALIZERS = new Set(['toLowerCase', 'toUpperCase', 'trim']);

function propertyName(node: ESTree.MemberExpression): string | null {
  return !node.computed && node.property.type === 'Identifier' ? node.property.name : null;
}

// `.message`, or an identifier named `message`, seen through toLowerCase/toUpperCase/trim.
function isMessageText(node: ESTree.Node | ESTree.SpreadElement): boolean {
  if (node.type === 'Identifier') return node.name === 'message';
  if (node.type === 'MemberExpression') return propertyName(node) === 'message';
  if (node.type === 'ChainExpression') return isMessageText(node.expression);
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
    const name = propertyName(node.callee);
    return name !== null && NORMALIZERS.has(name) && isMessageText(node.callee.object);
  }
  return false;
}

// Lesson implementer/api-error-codes: the API sends a machine-readable code; branching on its English text breaks
// when the wording changes.
export const noErrorTextParsing: CreateOnceRule = {
  meta: {
    type: 'problem',
    messages: {
      errorText:
        'Do not branch on error message text; the API sends a machine-readable code for this (lesson implementer/api-error-codes). Match on the code, or disable this line with a reason.',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'MemberExpression') {
          const name = propertyName(callee);
          if (
            name !== null &&
            TEXT_METHODS.has(name) &&
            (isMessageText(callee.object) || node.arguments.some(isMessageText))
          ) {
            context.report({ node, messageId: 'errorText' });
            return;
          }
        }
        if (callee.type === 'Identifier' && callee.name === 'RegExp' && node.arguments.some(isMessageText)) {
          context.report({ node, messageId: 'errorText' });
        }
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'RegExp' && node.arguments.some(isMessageText)) {
          context.report({ node, messageId: 'errorText' });
        }
      },
    };
  },
};
