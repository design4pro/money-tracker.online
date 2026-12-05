import type { ErrorHandler } from 'hono';

import type { AppEnv } from '../env';

/** Domain errors keep their `name` across the Durable Object RPC boundary, which is how they map to statuses. */
const STATUS_BY_ERROR_NAME: Record<string, 404 | 409 | 422> = {
  NotFoundError: 404,
  ValidationError: 422,
  ConcurrencyError: 409,
  ConflictError: 409,
};

export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  const status = STATUS_BY_ERROR_NAME[err.name];
  if (status) return c.json({ error: err.name, message: err.message }, status);
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
};
