import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['router-invalidate-sync']!;

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

const missing = [{ messageId: 'missingSync' }];

tester.run('router-invalidate-sync', rule, {
  valid: [
    'router.invalidate({ sync: true });',
    'router.invalidate({ sync: false });',
    'router.invalidate({ sync });',
    "router.invalidate({ 'sync': true });",
    'router.invalidate({ filter, sync: true });',
    'router.invalidate({ ...options, sync: false });',
    'router?.invalidate({ sync: true });',
    'useRouter().invalidate({ sync: true });',
    // Other receivers have their own `invalidate`.
    'queryClient.invalidate();',
    'cache.invalidate({});',
    'invalidate();',
    // Not a call, or another method.
    'const reload = router.invalidate;',
    "router.navigate({ to: '/login' });",
    // Documented gaps: an argument that is not an object literal, and computed access.
    'router.invalidate(options);',
    "router['invalidate']();",
  ],
  invalid: [
    { code: 'router.invalidate();', errors: missing },
    { code: 'async () => { await router.invalidate(); };', errors: missing },
    { code: 'void router.invalidate();', errors: missing },
    { code: 'const f = () => router.invalidate();', errors: missing },
    { code: 'router.invalidate({});', errors: missing },
    { code: 'router.invalidate({ filter });', errors: missing },
    { code: 'router.invalidate({ forcePending: true });', errors: missing },
    { code: 'router.invalidate({ ...options });', errors: missing },
    { code: 'router.invalidate({ [sync]: true });', errors: missing },
    { code: 'router?.invalidate();', errors: missing },
    { code: 'useRouter().invalidate();', errors: missing },
    { code: 'context.router.invalidate();', errors: missing },
    { code: '(router as AnyRouter).invalidate();', filename: 'a.ts', errors: missing },
    { code: 'router!.invalidate();', filename: 'a.ts', errors: missing },
  ],
});
