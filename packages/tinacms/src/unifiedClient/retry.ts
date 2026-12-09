export const RETRYABLE_STATUSES = [429, 503];

export type RetryOptions = {
  retryOn?: number[];
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxTotalWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export const parseRetryAfter = (
  value: string | null | undefined
): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
};

/** Errs towards true: a false positive only means fewer retries. */
export const isMutation = (query: string) =>
  /\bmutation\b/.test(query.replace(/#[^\n]*/g, ''));

/** Statuses a GraphQL operation may be retried on; a 503 may arrive after a mutation ran. */
export const retryableStatusesFor = (query: string) =>
  isMutation(query) ? [429] : RETRYABLE_STATUSES;

export async function fetchWithRetry(
  input: Parameters<typeof fetch>[0],
  init: Parameters<typeof fetch>[1],
  {
    retryOn = RETRYABLE_STATUSES,
    maxAttempts = 3,
    baseDelayMs = 500,
    maxDelayMs = 4000,
    maxTotalWaitMs = 10000,
    sleep = defaultSleep,
  }: RetryOptions = {}
): Promise<Response> {
  let waitedMs = 0;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(input, init);
    if (attempt >= maxAttempts || !retryOn.includes(res.status)) {
      return res;
    }
    const delayMs =
      parseRetryAfter(res.headers?.get('Retry-After')) ??
      Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
    if (waitedMs + delayMs > maxTotalWaitMs) {
      return res;
    }
    res.body?.cancel().catch(() => {});
    waitedMs += delayMs;
    await sleep(delayMs);
  }
}
