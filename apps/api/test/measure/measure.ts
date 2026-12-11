import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

import worker from '../../src/index';
import { countingD1, ORIGIN, type Client } from '../helpers';
import type { Endpoint, Range } from './endpoints';

export interface Figure {
  endpoint: string;
  range: string;
  path: string;
  rowsRead: number;
  queries: number;
  /** The median of the timed runs. */
  wallMs: number;
}

function lastMonths(months: number): Range {
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months + 1, 1));
  return { from: from.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10), months };
}

/** One request to the Worker with the given database, read to the end of its body. */
async function get(client: Client, path: string, db: D1Database): Promise<void> {
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.com/api${path}`, {
    headers: { cookie: client.cookie, origin: ORIGIN },
  });
  const response = await worker.fetch(request, { ...env, DB: db } as never, ctx);
  const body = await response.text();
  await waitOnExecutionContext(ctx);
  if (response.status !== 200) throw new Error(`GET ${path} answered ${response.status}: ${body}`);
}

/** The Workers clock moves only across I/O, so it is read after a timer: that counts the CPU spent since the last one. */
async function now(): Promise<number> {
  await new Promise((resolve) => setTimeout(resolve, 1));
  return Date.now();
}

/**
 * Asks every endpoint for the last 12 months and for all time (`years` of history), as the signed-in client. Rows read
 * and queries come from one metered request, the session lookup included; only the Worker's own D1 binding is metered,
 * so whatever a route reads inside `LedgerDO` is not counted. Wall time comes from separate unmetered requests, after
 * one to warm up.
 */
export async function measureEndpoints(
  client: Client,
  endpoints: Endpoint[],
  { years, runs }: { years: number; runs: number },
): Promise<Figure[]> {
  const ranges = [
    ['12 months', lastMonths(12)],
    ['all time', lastMonths(years * 12 + 1)],
  ] as const;

  const figures: Figure[] = [];
  for (const endpoint of endpoints) {
    for (const [label, range] of ranges) {
      const path = endpoint.path(range);
      const { d1, counter } = countingD1(env.DB, { meterRows: true });
      await get(client, path, d1);

      await get(client, path, env.DB);
      const times: number[] = [];
      for (let run = 0; run < runs; run++) {
        const start = await now();
        await get(client, path, env.DB);
        times.push((await now()) - start);
      }
      times.sort((a, b) => a - b);

      figures.push({
        endpoint: endpoint.name,
        range: label,
        path,
        rowsRead: counter.rowsRead,
        queries: counter.queries,
        wallMs: times[Math.floor(times.length / 2)]!,
      });
    }
  }
  return figures;
}
