import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

// `await`, `void`, parentheses and TS wrappers around a call do not use its answer.
function unwrap(node: ESTree.Expression): ESTree.Expression {
  if (node.type === 'AwaitExpression') return unwrap(node.argument);
  if (node.type === 'UnaryExpression' && node.operator === 'void') return unwrap(node.argument);
  return node.type === 'ParenthesizedExpression' ||
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSNonNullExpression' ||
    node.type === 'TSTypeAssertion'
    ? unwrap(node.expression)
    : node;
}

// `runDurableObjectAlarm` answers `false` when no alarm is scheduled any more, so a call that drops the answer passes
// even when it ran nothing.
export const doAlarmRunChecked: CreateOnceRule = {
  meta: {
    type: 'problem',
    messages: {
      unchecked:
        'Assert `expect(await runDurableObjectAlarm(stub)).toBe(true)`, or poll until the state settles like `finishChange` in `apps/api/test/helpers.ts`. The test runtime fires an alarm that is due by itself, and then this call returns `false` without running anything. Keep the alarm in the future when the test needs its own single run.',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ExpressionStatement(node) {
        const call = unwrap(node.expression);
        if (call.type !== 'CallExpression') return;
        if (call.callee.type !== 'Identifier' || call.callee.name !== 'runDurableObjectAlarm') return;
        context.report({ node: call, messageId: 'unchecked' });
      },
    };
  },
};
