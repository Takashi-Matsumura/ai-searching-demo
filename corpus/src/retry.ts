import { MAX_RETRY_DELAY_MS, RETRY_BASE_DELAY_MS } from "./config";

/** 指数バックオフ付きで fn を最大 maxAttempts 回実行する */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts: number,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const delay = Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, MAX_RETRY_DELAY_MS);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}
