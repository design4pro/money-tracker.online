import { Hono } from 'hono';

import type { HealthResponse } from '@mt/shared';

export const app = new Hono();

app.get('/health', (c) => {
  const body: HealthResponse = { status: 'ok', service: 'money-tracker-api' };
  return c.json(body);
});
