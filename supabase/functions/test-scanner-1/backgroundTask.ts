/** Supabase query builders are thenable, but they do not implement catch(). */

export function settleBackground(task: PromiseLike<unknown> | unknown): Promise<void> {
  return Promise.resolve(task).then(() => undefined);
}
