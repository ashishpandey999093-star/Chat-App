import { randomBytes } from 'node:crypto';

const localOrigins = [5173, 4173].flatMap((port) =>
  ['localhost', '127.0.0.1'].map((host) => `http://${host}:${port}`),
);

export function loadConfig({ demo, env = process.env }) {
  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be between 1 and 65535');

  const host = demo ? '127.0.0.1' : env.HOST?.trim() || '0.0.0.0';
  const shared = { demo, port, host };
  if (demo)
    return {
      ...shared,
      origins: localOrigins,
      secret: randomBytes(32).toString('hex'),
      trustProxy: false,
    };

  for (const key of ['MONGO_URL', 'REDIS_URL', 'APP_ORIGIN', 'FIREBASE_PROJECT_ID']) {
    if (!env[key]?.trim()) throw new Error(`Set ${key} or run npm run demo`);
  }

  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET) < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes');
  }

  const origins = env.APP_ORIGIN.split(',').map((value) => {
    const origin = value.trim();
    const url = new URL(origin);
    if (!['https:', 'http:'].includes(url.protocol) || origin.replace(/\/$/, '') !== url.origin) {
      throw new Error('APP_ORIGIN must contain comma-separated HTTP or HTTPS origins');
    }
    return url.origin;
  });

  return {
    ...shared,
    origins,
    secret: env.JWT_SECRET,
    mongoUrl: env.MONGO_URL,
    redisUrl: env.REDIS_URL,
    firebaseProjectId: env.FIREBASE_PROJECT_ID.trim(),
    trustProxy: env.RENDER === 'true',
  };
}
