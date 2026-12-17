import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { demoRepositories } from './demo/fixtures.js';
import { demoSecurity } from './demo/security.js';
import { connectMongo } from './infrastructure/mongo.js';
import { redisClient } from './infrastructure/redis.js';
import { firebaseTokenVerifier } from './modules/identity/firebase.identity.js';
import { createIdentity } from './modules/identity/identity.service.js';
import { createSessions } from './modules/identity/session.service.js';
import { mongoUsers } from './modules/identity/users.repository.js';
import { createConversations } from './modules/messaging/conversations.service.js';
import { mongoMessaging } from './modules/messaging/messaging.repository.js';
import { createMessages } from './modules/messaging/messages.service.js';
import { createPresence } from './modules/realtime/presence.service.js';
import { bindRealtime } from './modules/realtime/socket.gateway.js';
import { rateLimits, redisCounter } from './shared/rate-limit.js';

async function waitForStartup(work) {
  let timer;
  try {
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('Timed out preparing database indexes or connecting to Redis')),
        20000,
      );
    });

    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function useInfrastructure(config, cleanup) {
  if (config.demo) return { ...demoRepositories(), ...demoSecurity(), ready: () => true };

  const mongo = await connectMongo(config.mongoUrl);
  cleanup.push(() => mongo.destroy());

  const redis = redisClient(config.redisUrl);
  cleanup.push(() => redis.disconnect());

  const users = mongoUsers(mongo);
  const messaging = mongoMessaging(mongo);
  await waitForStartup(Promise.all([users.init(), messaging.init(), redis.ping()]));

  return {
    users,
    messaging,
    count: redisCounter(redis),
    ready: () => mongo.readyState === 1 && redis.status === 'ready',
  };
}

async function stopResources(cleanup) {
  for (const stop of cleanup.toReversed()) {
    try {
      await stop();
    } catch (error) {
      console.error('Shutdown:', error.message);
    }
  }
}

export async function createChat({ demo = false, env, verifyFirebaseToken } = {}) {
  const config = loadConfig({ demo, env });
  const cleanup = [];

  try {
    const infrastructure = await useInfrastructure(config, cleanup);
    const events = new EventEmitter();
    const presence = createPresence();
    const limits = rateLimits(infrastructure.count);

    const issuer = demo ? undefined : `firebase-google:${config.firebaseProjectId}`;
    const sessions = createSessions(config.secret, issuer);
    const verifyToken = demo
      ? undefined
      : (verifyFirebaseToken ?? firebaseTokenVerifier(config.firebaseProjectId));
    const identity = createIdentity({
      users: infrastructure.users,
      sessions,
      limits,
      demo,
      verifyToken,
    });

    const repository = infrastructure.messaging;
    const conversations = createConversations({ repository, identity, presence });
    const messages = createMessages({ repository, conversations, limits, events });

    let closing;
    let stopping = false;
    const ready = () => !stopping && infrastructure.ready();

    const server = createServer(
      createApp({ config, ready, identity, sessions, conversations, messages }),
    );
    const realtime = bindRealtime(server, {
      origins: config.origins,
      identity,
      sessions,
      conversations,
      presence,
      events,
    });
    cleanup.push(() => realtime.close());

    return {
      server,
      config,
      close() {
        stopping = true;
        closing ??= stopResources(cleanup);
        return closing;
      },
    };
  } catch (error) {
    await stopResources(cleanup);
    throw error;
  }
}
