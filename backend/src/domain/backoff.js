// Așteptare exponențială cu jitter: 1x, 2x, 4x..., plafonată.
// Dacă registrul trimite Retry-After, nu revenim mai devreme de atât.
export function backoffDelay(attempt, { backoffMs, maxBackoffMs }, retryAfterMs = 0, random = Math.random) {
  const ceiling = Math.min(maxBackoffMs, backoffMs * 2 ** (attempt - 1));
  const jittered = ceiling / 2 + random() * (ceiling / 2);
  return Math.round(Math.max(jittered, Math.min(retryAfterMs, maxBackoffMs)));
}
