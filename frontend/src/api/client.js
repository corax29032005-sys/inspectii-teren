// Toate cererile trec pe aici. Erorile au mereu aceeași formă:
//   status 0 = nu știm dacă serverul a primit cererea (fără rețea, timeout, răspuns pierdut)
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

const TIMEOUT_MS = 20000;

export function createApi({ getToken, deviceId = null, onUnauthenticated = () => {}, baseUrl = '' }) {
  async function send(method, path, { json, body, headers } = {}) {
    const token = getToken();
    let response;
    let text;
    try {
      response = await fetch(`${baseUrl}/api${path}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          ...(json !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(deviceId && { 'X-Device-Id': deviceId }),
          ...headers
        },
        body: json !== undefined ? JSON.stringify(json) : body
      });
      if (response.ok && response.headers.get('Content-Type')?.startsWith('image/')) return await response.blob();
      text = await response.text();
    } catch {
      throw new ApiError(0, 'NETWORK', 'Nu am putut contacta serverul. Verifică conexiunea și încearcă din nou.');
    }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* un proxy poate răspunde cu HTML */ }
    if (response.ok) return data;

    const error = new ApiError(response.status, data?.error?.code ?? 'UNEXPECTED',
      data?.error?.message ?? 'Serverul nu răspunde cum trebuie. Încearcă din nou peste câteva momente.', data?.error?.details);
    if (error.code === 'UNAUTHENTICATED') onUnauthenticated();
    throw error;
  }

  return {
    get: (path) => send('GET', path),
    post: (path, json = {}) => send('POST', path, { json }),
    put: (path, json) => send('PUT', path, { json }),
    patch: (path, json) => send('PATCH', path, { json }),
    delete: (path) => send('DELETE', path),
    putImage: (path, bytes, mime) => send('PUT', path, { body: bytes, headers: { 'Content-Type': mime } })
  };
}
