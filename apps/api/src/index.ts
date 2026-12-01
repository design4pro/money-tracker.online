import { app } from './app';
import type { Bindings } from './env';
import { refreshRates } from './lib/refresh-rates';

export { LedgerDO } from './ledger-do';

export default {
  fetch: app.fetch,
  /** Daily Cron Trigger (see wrangler.jsonc). A failure is logged and retried by the next run. */
  async scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(
      refreshRates(env.DB).then(
        (count) => console.log(`exchange rates refreshed: ${count} quotes`),
        (error) => console.error('exchange rate refresh failed', error),
      ),
    );
  },
} satisfies ExportedHandler<Bindings>;
