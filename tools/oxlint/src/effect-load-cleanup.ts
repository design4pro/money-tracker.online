import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect']);
const STATE_HOOKS = new Set(['useState', 'useReducer']);
const PROMISE_METHODS = new Set(['then', 'catch', 'finally']);

/** `name` in `name()` and `React.name()`. */
function calledName(node: ESTree.Node): string | null {
  if (node.type !== 'CallExpression') return null;
  const { callee } = node;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
    return callee.property.name;
  }
  return null;
}

function isPromiseCall(node: ESTree.Node): node is ESTree.CallExpression {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    PROMISE_METHODS.has(calledName(node) ?? '')
  );
}

function isFunction(node: ESTree.Node): node is FunctionNode {
  return (
    node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration'
  );
}

function enclosingFunction(node: ESTree.Node): FunctionNode | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return parent;
  }
  return null;
}

function isEffectCallback(node: FunctionNode): boolean {
  const { parent } = node;
  return (
    parent?.type === 'CallExpression' && parent.arguments[0] === node && EFFECT_HOOKS.has(calledName(parent) ?? '')
  );
}

/** Whether returning this value can hand React a cleanup function. */
function canBeCleanup(value: ESTree.Node): boolean {
  if (value.type === 'Literal') return false;
  if (value.type === 'Identifier') return value.name !== 'undefined';
  if (value.type === 'UnaryExpression') return value.operator !== 'void';
  return !isPromiseCall(value);
}

// An effect that sets state when a load answers must return a cleanup, so that an out-of-date answer is ignored
// (CODING_STANDARDS.md, Loads in effects). Only loads written inside the effect are seen.
export const effectLoadCleanup: CreateOnceRule = {
  meta: {
    type: 'problem',
    messages: {
      missingCleanup:
        'This effect sets state after a load but returns no cleanup, so an out-of-date answer can be applied. Return one that makes the effect ignore the answer: a stale flag or an AbortController.',
    },
    schema: [],
  },
  createOnce(context) {
    let setters = new Set<string>();
    /** Calls that run a setter now (`setX(1)`) or hand it to a promise (`.then(setX)`). */
    let calls: ESTree.CallExpression[] = [];
    let firstAwait = new Map<FunctionNode, number>();
    let cleanedUp = new Set<FunctionNode>();

    /** The effect in which `call` sets state only after a promise or an `await`, if any. */
    function effectSettingLate(call: ESTree.CallExpression, handedToPromise: boolean): FunctionNode | null {
      let late = handedToPromise;
      for (let fn = enclosingFunction(call); fn; fn = enclosingFunction(fn)) {
        const awaitAt = firstAwait.get(fn);
        // `setX(await load())` starts before the `await` and ends after it.
        if (awaitAt !== undefined && call.range[1] > awaitAt) late = true;
        if (isEffectCallback(fn)) return late ? fn : null;
        if (fn.parent && isPromiseCall(fn.parent) && fn.parent.arguments.includes(fn as ESTree.Expression)) {
          late = true;
        }
      }
      return null;
    }

    return {
      before() {
        setters = new Set();
        calls = [];
        firstAwait = new Map();
        cleanedUp = new Set();
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'ArrayPattern' || !node.init) return;
        if (!STATE_HOOKS.has(calledName(node.init) ?? '')) return;
        const setter = node.id.elements[1];
        if (setter?.type === 'Identifier') setters.add(setter.name);
      },
      CallExpression(node) {
        calls.push(node);
      },
      AwaitExpression(node) {
        const fn = enclosingFunction(node);
        if (fn && !firstAwait.has(fn)) firstAwait.set(fn, node.range[0]);
      },
      ReturnStatement(node) {
        const fn = enclosingFunction(node);
        if (fn && node.argument && canBeCleanup(node.argument)) cleanedUp.add(fn);
      },
      'Program:exit'() {
        const reported = new Set<FunctionNode>();
        for (const call of calls) {
          const isSetter = (node: ESTree.Node) => node.type === 'Identifier' && setters.has(node.name);
          const handedToPromise = isPromiseCall(call) && call.arguments.some(isSetter);
          if (!handedToPromise && !isSetter(call.callee)) continue;
          const effect = effectSettingLate(call, handedToPromise);
          if (!effect || reported.has(effect)) continue;
          reported.add(effect);
          // An arrow without braces returns its body; an async effect returns a promise, never a cleanup.
          const returnsCleanup =
            effect.body && effect.body.type !== 'BlockStatement' ? canBeCleanup(effect.body) : cleanedUp.has(effect);
          if (effect.async || !returnsCleanup) {
            context.report({ node: (effect.parent as ESTree.CallExpression).callee, messageId: 'missingCleanup' });
          }
        }
      },
    };
  },
};
