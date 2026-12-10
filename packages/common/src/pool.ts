// Bounded-concurrency helper used for Jev requests and Graph reads.

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

export type Limiter = <T>(fn: () => Promise<T>) => Promise<T>;

/** A semaphore: at most `max` calls of `fn` run at once; the rest wait in FIFO order. */
export function createLimiter(max: number): Limiter {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (fn) => {
    if (active < max) active++;
    // The releasing call hands its slot straight to us, so `active` stays unchanged.
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

/**
 * Runs `fn` over `items` with at most `concurrency` calls in flight. Results keep the
 * input order, and each one records its own success or error; the pool itself never
 * rejects.
 */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<Settled<R>[]> {
  const results: Settled<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { ok: true, value: await fn(items[index] as T, index) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  };
  const workers = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}
