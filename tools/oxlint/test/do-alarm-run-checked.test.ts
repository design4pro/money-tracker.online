import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import plugin from '../src/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = plugin.rules['do-alarm-run-checked']!;

const tester = new RuleTester({ languageOptions: { sourceType: 'module' } });

const unchecked = [{ messageId: 'unchecked' }];

tester.run('do-alarm-run-checked', rule, {
  valid: [
    'async () => { expect(await runDurableObjectAlarm(stub)).toBe(true); };',
    'async () => { const ran = await runDurableObjectAlarm(stub); };',
    'async () => { ran = await runDurableObjectAlarm(stub); };',
    'async () => { if (!(await runDurableObjectAlarm(stub))) return; };',
    'async () => { return runDurableObjectAlarm(stub); };',
    'const run = () => runDurableObjectAlarm(stub);',
    'const runs = [runDurableObjectAlarm(stub)];',
    // Not a call, or another function.
    'runDurableObjectAlarm;',
    'async () => { await runInDurableObject(stub, check); };',
    'async () => { await instance.alarm(); };',
    // Documented gaps: another name for the function, and a result dropped further on.
    'async () => { await test.runDurableObjectAlarm(stub); };',
    'runDurableObjectAlarm(stub).then(done);',
    'async () => { await Promise.all([runDurableObjectAlarm(stub)]); };',
  ],
  invalid: [
    { code: 'runDurableObjectAlarm(stub);', errors: unchecked },
    { code: 'async () => { await runDurableObjectAlarm(stub); };', errors: unchecked },
    { code: 'await runDurableObjectAlarm(env.LEDGER.getByName(name));', errors: unchecked },
    { code: 'async () => { for (;;) await runDurableObjectAlarm(stub); };', errors: unchecked },
    { code: 'void runDurableObjectAlarm(stub);', errors: unchecked },
    { code: 'async () => { await (runDurableObjectAlarm(stub)); };', errors: unchecked },
    { code: 'async () => { (await runDurableObjectAlarm(stub))!; };', filename: 'a.ts', errors: unchecked },
  ],
});
