/*
 * `name` is set explicitly: errors crossing a Durable Object RPC boundary lose their class, but keep their name,
 * which is how the HTTP layer maps them to status codes.
 */
export class NotFoundError extends Error {
  override name = 'NotFoundError';
}
export class ValidationError extends Error {
  override name = 'ValidationError';
}
/** The compare-and-set on `accounts.version` kept losing: another writer is hammering the same account. */
export class ConcurrencyError extends Error {
  override name = 'ConcurrencyError';
}
