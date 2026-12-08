import { app } from './app';
import type { Bindings } from './env';
import { sweepExpiredDemos } from './lib/demo';
import { deleteEarlierDemoStartCounts } from './lib/demo-limits';
import { purgeExpiredTrash } from './lib/purge-trash';
import { recordDueRecurring } from './lib/recurring';
import { refreshRates } from './lib/refresh-rates';

export { LedgerDO } from './ledger-do';

export default {
  fetch: app.fetch,
  /** Daily Cron Trigger (see wrangler.jsonc). Each job logs its own failure; the next run retries it. */
  async scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    const job = (name: string, run: () => Promise<number>) =>
      run().then(
        (count) => console.log(`${name}: ${count}`),
        (error) => console.error(`${name} failed`, error),
      );
    ctx.waitUntil(
      Promise.all([
        job('expired demo accounts removed', () => sweepExpiredDemos(env)),
        job('earlier demo start counts deleted', () => deleteEarlierDemoStartCounts(env, new Date())),
        job('exchange rates refreshed', () => refreshRates(env.DB)),
        job('trash purged', () => purgeExpiredTrash(env)),
        job('recurring payments recorded', () => recordDueRecurring(env, new Date().toISOString().slice(0, 10))),
      ]),
    );
  },
} satisfies ExportedHandler<Bindings>;
