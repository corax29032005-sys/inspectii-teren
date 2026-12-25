// Toată configurația vine din variabile de mediu și este verificată la pornire.
const int = (value, fallback) => {
  const n = Number(value ?? fallback);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Valoare numerică invalidă în configurație: ${value}`);
  return n;
};

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET lipsește sau are sub 32 de caractere. Rulează `npm run setup`.');
  }
  return {
    production,
    port: int(env.PORT, 3000),
    dbFile: env.DB_FILE || './data/inspectii.sqlite',
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '12h',
    corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()),
    frontendDir: env.FRONTEND_DIR || null,
    loginLimit: int(env.LOGIN_LIMIT, 20),
    startSimulator: !production && env.START_SIMULATOR === 'true',
    networkSimulator: !production && env.NETWORK_SIMULATOR === 'true',
    registry: {
      url: env.REGISTRY_URL || 'http://localhost:4001',
      timeoutMs: int(env.REGISTRY_TIMEOUT_MS, 2000),
      maxAttempts: int(env.REGISTRY_MAX_ATTEMPTS, 5),
      backoffMs: int(env.REGISTRY_BACKOFF_MS, 500),
      maxBackoffMs: int(env.REGISTRY_MAX_BACKOFF_MS, 60000),
      pollMs: int(env.REGISTRY_POLL_MS, 1000)
    }
  };
}
