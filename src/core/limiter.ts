export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * Run at most `limit` tasks at once; extra tasks wait in FIFO order.
 *
 * A finishing task hands its slot directly to the next waiter, so a newcomer
 * can never slip in between a release and the waiter resuming.
 */
export function createLimiter(limit: number): Limiter {
  let active = 0;
  const queue: Array<() => void> = [];

  return async function <T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => queue.push(resolve));
    } else {
      active += 1;
    }

    try {
      return await task();
    } finally {
      const next = queue.shift();
      if (next) {
        next();
      } else {
        active -= 1;
      }
    }
  };
}
