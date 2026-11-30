/**
 * Message safe to show a user for a caught error. Only plain `Error`s thrown
 * deliberately by our own code (with a user-facing message) pass through;
 * anything else (Prisma, network, runtime) could reveal internals such as
 * table / constraint names, so it is logged server-side and replaced.
 */
export function publicErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.constructor === Error && err.message) return err.message;
  console.error('[ACTION_ERROR]', err instanceof Error ? `${err.name}: ${err.message}` : err);
  return fallback;
}
