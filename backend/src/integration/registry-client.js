// Client HTTP pentru Registrul Central. Face o singură încercare și clasifică rezultatul;
// reîncercările sunt treaba lucrătorului, care le păstrează în baza de date.
export class RegistryError extends Error {
  constructor(code, { retryable, retryAfterMs = 0 }) {
    super(code);
    this.code = code;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

export function registryClient({ url, timeoutMs }) {
  async function send(idempotencyKey, report) {
    let response;
    let body;
    try {
      response = await fetch(`${url}/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(report),
        signal: AbortSignal.timeout(timeoutMs) // acoperă și citirea corpului
      });
      body = await response.json().catch((error) => {
        if (error.name === 'TimeoutError') throw error;
        return null;
      });
    } catch (error) {
      // La timeout nu știm dacă registrul a salvat raportul. Reîncercarea este sigură
      // pentru că folosește aceeași Idempotency-Key.
      throw new RegistryError(error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', { retryable: true });
    }

    if (response.status === 429) {
      const seconds = Number(response.headers.get('Retry-After')) || 0;
      throw new RegistryError('RATE_LIMITED', { retryable: true, retryAfterMs: seconds * 1000 });
    }
    if (response.status >= 500) throw new RegistryError(`HTTP_${response.status}`, { retryable: true });
    if (!response.ok) throw new RegistryError(`HTTP_${response.status}`, { retryable: false });

    // Un răspuns duplicat poate aparține altei cereri. Îl acceptăm doar dacă are cheia noastră.
    if (typeof body?.reference !== 'string') throw new RegistryError('INVALID_RESPONSE', { retryable: true });
    if (body.idempotencyKey !== idempotencyKey) throw new RegistryError('MISMATCHED_RESPONSE', { retryable: true });
    return body;
  }
  return { send };
}
