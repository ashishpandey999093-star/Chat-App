import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { io } from 'socket.io-client';
import { createChat } from '../src/runtime.js';

test('authenticated chat, safe retries, read receipts, and image access', { timeout: 15000 }, async (t) => {
  const chat = await createChat({ demo: true });
  chat.server.listen(0, '127.0.0.1');
  await once(chat.server, 'listening');
  const url = `http://127.0.0.1:${chat.server.address().port}`;
  const clients = [];
  t.after(async () => { for (const client of clients) client.disconnect(); await chat.close(); });

  async function request(path, { token, body, ...options } = {}) {
    const form = body instanceof FormData;
    return fetch(`${url}${path}`, { ...options, method: body ? 'POST' : 'GET', body: body && (form ? body : JSON.stringify(body)),
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !form && { 'Content-Type': 'application/json' }) } });
  }
  const response = (path, options) => request(`/api${path}`, options);
  const json = async (path, options) => (await response(path, options)).json();
  const socket = (token) => {
    const client = io(url, { auth: { token }, autoConnect: false, reconnection: false });
    clients.push(client);
    return client;
  };
  const event = (client, name, wait = 2500) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), wait);
    client.once(name, (data) => { clearTimeout(timeout); resolve(data); });
  });

  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.match(health.headers.get('X-Request-Id'), /^[\da-f-]{36}$/);
  assert.equal((await response('/conversations')).status, 401);
  const unknown = socket('invalid');
  const rejected = event(unknown, 'connect_error');
  unknown.connect();
  assert.match((await rejected).message, /sign in/i);

  const alex = await json('/auth/demo', { body: { actor: 'alex' } });
  const maya = await json('/auth/demo', { body: { actor: 'maya' } });
  const jordan = await json('/auth/demo', { body: { actor: 'jordan' } });
  assert.equal(jordan.user.id, 'jordan');

  const { conversation } = await json('/conversations', { token: alex.token, body: { peer: maya.user.id } });
  const path = `/conversations/${encodeURIComponent(conversation.id)}`;
  assert.equal((await response(`${path}/messages`, { token: jordan.token })).status, 404);

  const alexSocket = socket(alex.token);
  const mayaSocket = socket(maya.token);
  const alexReady = event(alexSocket, 'connect');
  const mayaReady = event(mayaSocket, 'connect');
  alexSocket.connect();
  mayaSocket.connect();
  await Promise.all([alexReady, mayaReady]);
  const typing = event(mayaSocket, 'typing');
  alexSocket.emit('typing', { conversation: conversation.id, active: true });
  assert.equal((await typing).user, alex.user.id);

  const received = event(mayaSocket, 'message');
  const body = { text: 'A real-time test message', clientId: randomUUID() };
  const requests = await Promise.all(Array.from({ length: 2 }, () => response(`${path}/messages`, { token: alex.token, body })));
  assert.deepEqual(requests.map(({ status }) => status).sort(), [200, 201]);
  const [{ message }, retry] = await Promise.all(requests.map((item) => item.json()));
  assert.equal(retry.message.id, message.id);
  assert.equal((await received).id, message.id);
  const read = event(alexSocket, 'read');
  await json(`${path}/read`, { token: maya.token, body: { messageId: message.id } });
  assert.equal((await read).user, maya.user.id);

  mayaSocket.disconnect();
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64');
  const upload = new FormData();
  upload.set('clientId', randomUUID());
  upload.set('image', new Blob([image], { type: 'image/png' }), 'pixel.png');
  const attached = (await json(`${path}/messages`, { token: alex.token, body: upload })).message;
  const history = await json(`${path}/messages`, { token: maya.token });
  assert.equal(history.messages.filter((item) => item.id === message.id).length, 1);
  assert.equal(history.messages.at(-1).image.id, attached.image.id);
  assert.deepEqual(Object.keys(history.messages.at(-1).image).sort(), ['id', 'name']);
  const file = await response(`/images/${attached.image.id}`, { token: maya.token });
  assert.equal(file.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), image);
  assert.equal((await response(`/images/${attached.image.id}`, { token: jordan.token })).status, 404);

  const expiredSoon = socket(jwt.sign({}, chat.config.secret, { subject: alex.user.id, expiresIn: '3s', algorithm: 'HS256' }));
  const expires = event(expiredSoon, 'disconnect', 4500);
  const connected = event(expiredSoon, 'connect');
  expiredSoon.connect();
  await connected;
  assert.equal(await expires, 'io server disconnect');
});
