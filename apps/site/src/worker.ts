// The adapter's request handler plus `scheduled()`, so the Cron Trigger reaches EmDash (scheduled publishing).
export { EmDashWorker as default } from '@emdash-cms/cloudflare/worker';
