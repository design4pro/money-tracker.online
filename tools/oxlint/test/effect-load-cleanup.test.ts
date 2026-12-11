import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['effect-load-cleanup']!;

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

const missing = [{ messageId: 'missingCleanup' }];

/** An effect in a component with one state setter, `setX`. */
const effect = (body: string) => `function C() { const [x, setX] = useState(null); useEffect(() => { ${body} }, []); }`;

tester.run('effect-load-cleanup', rule, {
  valid: [
    // A cleanup is there to make the answer stale.
    effect('let stale = false; load().then((r) => { if (!stale) setX(r); }); return () => { stale = true; };'),
    effect('const c = new AbortController(); load(c.signal).then(setX); return () => c.abort();'),
    effect('let stale = false; (async () => { const r = await load(); if (!stale) setX(r); })(); return cleanup;'),
    effect('if (!id) return; load().then(setX); return () => {};'),
    // State set at once, not after a load.
    effect('setX(1);'),
    effect('setX(1); void navigate({ replace: true });'),
    effect('const save = async () => { setX(true); await send(); }; void save();'),
    effect('setTimeout(() => setX(1), 10);'),
    effect("window.addEventListener('resize', () => setX(1));"),
    // A load that sets no state.
    effect('load().then(() => field.current?.focus());'),
    effect('(async () => { await load(); field.current?.focus(); })();'),
    // Only `useState` and `useReducer` setters count.
    effect('load().then((r) => setCookie(r));'),
    effect('load().then(setTimeout);'),
    // Not an effect.
    'function C() { const [x, setX] = useState(null); const go = useCallback(async () => { await load(); setX(1); }, []); }',
    'function C() { const [x, setX] = useState(null); async function onSubmit() { await send(); setX(1); } }',
    // Documented gaps: the load lives outside the effect, and a cleanup that guards nothing.
    effect('void reload();'),
    effect('load().then(setX); return () => clearTimeout(timer);'),
  ],
  invalid: [
    { code: effect('load().then((r) => setX(r.count));'), errors: missing },
    { code: effect('load().then(setX);'), errors: missing },
    { code: effect('load().then(show, (e) => setX(e));'), errors: missing },
    { code: effect('load().catch((e) => { setX(e); });'), errors: missing },
    { code: effect('load().finally(function () { setX(false); });'), errors: missing },
    { code: effect('load().then((rows) => rows.forEach((row) => setX(row)));'), errors: missing },
    { code: effect('(async () => { const r = await load(); setX(r); })();'), errors: missing },
    { code: effect('async function run() { setX(await load()); } void run();'), errors: missing },
    {
      code: effect('const run = async () => { try { await load(); } catch (e) { setX(e); } }; run();'),
      errors: missing,
    },
    { code: effect('setTimeout(async () => { await load(); setX(1); }, 10);'), errors: missing },
    // Returns that are not a cleanup.
    { code: effect('if (!id) return; load().then(setX);'), errors: missing },
    { code: effect('if (!id) return undefined; load().then(setX);'), errors: missing },
    { code: effect('return load().then(setX);'), errors: missing },
    { code: effect('load().then((r) => { setX(r); return () => {}; });'), errors: missing },
    // One report per effect.
    { code: effect('load().then(setX, setX);'), errors: missing },
    {
      code: 'function C() { const [x, setX] = useState(null); useEffect(() => void load().then(setX), []); }',
      errors: missing,
    },
    {
      code: 'function C() { const [x, setX] = React.useState(null); React.useEffect(() => { load().then(setX); }, []); }',
      errors: missing,
    },
    {
      code: 'function C() { const [s, dispatch] = useReducer(reduce, 0); useLayoutEffect(() => { load().then(dispatch); }, []); }',
      errors: missing,
    },
  ],
});
