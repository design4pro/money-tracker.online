import { expect, it } from 'vitest';

import { signUp } from '../helpers';
import { ENDPOINTS } from './endpoints';
import { LARGE_LEDGER, seedLargeLedger } from './large-ledger';
import { measureEndpoints } from './measure';

const RUNS = 5;

it('analytics cost on a large ledger', async () => {
  const client = await signUp('large@example.com');
  const seedStart = Date.now();
  await seedLargeLedger(client, LARGE_LEDGER);
  const seconds = Math.round((Date.now() - seedStart) / 1000);

  const figures = await measureEndpoints(client, ENDPOINTS, { years: LARGE_LEDGER.years, runs: RUNS });

  expect(figures).toHaveLength(ENDPOINTS.length * 2);
  const { transactions, years, accounts, categories } = LARGE_LEDGER;
  console.log(
    [
      `Seeded ${transactions} transactions over ${years} years, ${accounts} accounts, ${categories} categories in ${seconds} s.`,
      `Wall time is the median of ${RUNS} local requests.`,
      '',
      '| Endpoint | Range | Rows read | D1 queries | Wall time (ms) | Request |',
      '| --- | --- | ---: | ---: | ---: | --- |',
      ...figures.map(
        (f) => `| ${f.endpoint} | ${f.range} | ${f.rowsRead} | ${f.queries} | ${f.wallMs} | \`${f.path}\` |`,
      ),
      '',
      ...ENDPOINTS.flatMap((e) => (e.note ? [`- ${e.name}: ${e.note}`] : [])),
    ].join('\n'),
  );
});
