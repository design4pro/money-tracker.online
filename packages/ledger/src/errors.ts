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
/** A real transaction was asked to become planned again; only planned to real (confirming) is allowed. */
export class PlannedFlipError extends Error {
  override name = 'PlannedFlipError';
}
/** The compare-and-set on `accounts.version` kept losing: another writer is hammering the same account. */
export class ConcurrencyError extends Error {
  override name = 'ConcurrencyError';
}
/** The request conflicts with the current state of the data, such as deleting a transfer that is not in the trash. */
export class ConflictError extends Error {
  override name = 'ConflictError';
}
