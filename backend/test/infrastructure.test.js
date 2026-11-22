import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { hash } from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { connectMongo } from '../src/infrastructure/mongo.js';
import { redisClient } from '../src/infrastructure/redis.js';
import { mongoUsers } from '../src/modules/identity/users.repository.js';
import { mongoMessaging } from '../src/modules/messaging/messaging.repository.js';
import { createChat } from '../src/runtime.js';
import { rateLimits, redisCounter } from '../src/shared/rate-limit.js';

const { RELAY_TEST_MONGO_URL: mongoUrl, RELAY_TEST_REDIS_URL: redisUrl } = process.env;

function testDatabaseUrl() {
  const url = new URL(mongoUrl);
  url.pathname = `/test_${randomUUID().replaceAll('-', '')}`;
  return url.toString();
}

test('MongoDB stores attachments atomically, deduplicates sends, and reads legacy media', {
  skip: !mongoUrl, timeout: 15000,
}, async (t) => {
  const connection = await connectMongo(testDatabaseUrl());
  t.after(async () => {
    try { await connection.dropDatabase(); }
    finally { await connection.destroy(); }
  });
  const users = mongoUsers(connection);
  const messages = mongoMessaging(connection);
  await Promise.all([users.init(), messages.init()]);

  const alice = await users.addUser({ email: 'alice@example.test', name: 'Alice', color: 'violet', password: 'test-fixture' });
  const bob = await users.addUser({ email: 'bob@example.test', name: 'Bob', color: 'teal', password: 'test-fixture' });
  assert.equal((await users.byId(alice._id)).password, undefined);
  assert.equal((await users.byEmail(alice.email)).password, 'test-fixture');
  const members = [alice._id, bob._id].sort();
  const room = await messages.ensure(members.join(':'), members);
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const image = { id: randomUUID(), name: 'image.png', type: 'image/png', bytes };
  const data = { conversation: room._id, sender: alice._id, clientId: randomUUID(), text: '', image, createdAt: new Date() };
  const results = await Promise.all([messages.addMessage(data), messages.addMessage(data)]);
  assert.equal(results.filter(({ created }) => created).length, 1);
  assert.equal(String(results[0].item._id), String(results[1].item._id));
  assert.equal((await messages.history(room._id, '')).length, 1);
  assert.equal((await messages.latest(room._id)).image.bytes, undefined);
  const metadata = await messages.findImage(image.id);
  assert.equal(metadata.conversation, room._id);
  assert.deepEqual(Buffer.from(await messages.readImage(image.id, metadata)), bytes);
  assert.equal(await messages.markRead(room._id, bob._id, data.createdAt), true);
  assert.equal(await messages.markRead(room._id, bob._id, data.createdAt), false);

  const legacy = { id: randomUUID(), name: 'old.png', type: 'image/png' };
  await connection.model('Image').create({ ...legacy, _id: legacy.id, conversation: room._id, bytes });
  await messages.addMessage({ ...data, clientId: randomUUID(), image: legacy });
  const legacyMetadata = await messages.findImage(legacy.id);
  assert.deepEqual(Buffer.from(await messages.readImage(legacy.id, legacyMetadata)), bytes);
});

test('Redis rate limits repeated requests', {
  skip: !redisUrl, timeout: 15000,
}, async (t) => {
  const redis = redisClient(redisUrl);
  t.after(() => redis.disconnect());
  const limits = rateLimits(redisCounter(redis));
  const subject = randomUUID();
  await limits.enforce('test', subject, 2, 10);
  await limits.enforce('test', subject, 2, 10);
  await assert.rejects(limits.enforce('test', subject, 2, 10), { status: 429 });
});

test('production backend requires verified Google sign-in and preserves linked chat profiles', {
  skip: !mongoUrl || !redisUrl, timeout: 15000,
}, async (t) => {
  const database = testDatabaseUrl();
  const cleanup = await connectMongo(database);
  let chat;
  t.after(async () => {
    try {
      await chat?.close();
      await cleanup.dropDatabase();
    } finally { await cleanup.destroy(); }
  });
  const secret = randomUUID();
  const legacyEmail = `legacy-${randomUUID()}@example.test`;
  const firebaseEmail = `new-${randomUUID()}@example.test`;
  const google = { sign_in_provider: 'google.com' };
  const tokens = {
    unverified: { uid: 'new-uid', email: firebaseEmail, email_verified: false, firebase: google },
    password: { uid: 'new-uid', email: firebaseEmail, email_verified: true, firebase: { sign_in_provider: 'password' } },
    verified: { uid: 'new-uid', email: firebaseEmail, email_verified: true, name: 'Taylor Reed', firebase: google },
    legacy: { uid: 'legacy-uid', email: legacyEmail, email_verified: true, firebase: google },
    conflict: { uid: 'different-uid', email: legacyEmail, email_verified: true, firebase: google },
  };
  chat = await createChat({ env: {
    APP_ORIGIN: 'http://127.0.0.1:5173', MONGO_URL: database, REDIS_URL: redisUrl,
    JWT_SECRET: secret, FIREBASE_PROJECT_ID: 'chat-auth-test',
  }, verifyFirebaseToken: async (token) => {
    if (!Object.hasOwn(tokens, token)) throw new Error('Invalid Firebase token');
    return tokens[token];
  } });
  chat.server.listen(0, '127.0.0.1');
  await once(chat.server, 'listening');
  const base = `http://127.0.0.1:${chat.server.address().port}`;
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ready' });
  assert.deepEqual(await (await fetch(`${base}/api/info`)).json(), { demo: false });
  const requestAuth = (action, body) => fetch(`${base}/api/auth/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const users = mongoUsers(cleanup);
  const legacyPassword = 'previous-chat-password';
  const legacy = await users.addUser({ email: legacyEmail, name: 'Legacy', color: 'violet', password: await hash(legacyPassword, 4) });
  assert.equal((await requestAuth('register', { email: firebaseEmail, password: legacyPassword })).status, 401);
  assert.equal((await requestAuth('login', { email: legacyEmail, password: legacyPassword })).status, 401);
  const oldToken = jwt.sign({}, secret, { subject: legacy._id, expiresIn: '7d' });
  assert.equal((await fetch(`${base}/api/people`, { headers: { Authorization: `Bearer ${oldToken}` } })).status, 401);
  assert.equal((await requestAuth('firebase', { idToken: 'invalid' })).status, 401);
  assert.equal((await requestAuth('firebase', { idToken: 'unverified', email_verified: true })).status, 403);
  assert.equal((await requestAuth('firebase', { idToken: 'password' })).status, 403);
  assert.equal(await users.byEmail(firebaseEmail), null);
  const registration = await requestAuth('firebase', { idToken: 'verified' });
  assert.equal(registration.status, 200);
  const { user, token } = await registration.json();
  const saved = await users.byEmail(firebaseEmail);
  assert.equal(saved._id, user.id);
  assert.equal(saved.firebaseUid, 'new-uid');
  assert.equal(saved.password, undefined);
  assert.equal((await fetch(`${base}/api/people`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await requestAuth('firebase', { idToken: 'legacy' })).status, 409);
  assert.equal((await requestAuth('firebase', { idToken: 'legacy', previousPassword: 'wrong-password' })).status, 401);
  const linked = await requestAuth('firebase', { idToken: 'legacy', previousPassword: legacyPassword });
  assert.equal(linked.status, 200);
  assert.equal((await linked.json()).user.id, legacy._id);
  assert.equal((await users.byEmail(legacyEmail)).password, undefined);
  assert.equal((await requestAuth('firebase', { idToken: 'legacy' })).status, 200);
  assert.equal((await requestAuth('firebase', { idToken: 'conflict', previousPassword: legacyPassword })).status, 403);
  const demo = await fetch(`${base}/api/auth/demo`, { method: 'POST', body: '{}' });
  assert.equal(demo.status, 401);
  await chat.close();
  assert.equal(chat.server.listening, false);
});
