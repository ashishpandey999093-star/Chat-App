import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { io } from 'socket.io-client';
import { createChat } from '../src/runtime.js';

test(
  'authenticated chat, safe retries, read receipts, and image access',
  { timeout: 15000 },
  async (t) => {
    const chat = await createChat({ demo: true });
    chat.server.listen(0, '127.0.0.1');
    await once(chat.server, 'listening');
    const url = `http://127.0.0.1:${chat.server.address().port}`;
    const clients = [];
    t.after(async () => {
      for (const client of clients) client.disconnect();
      await chat.close();
    });

    async function request(path, { token, body, ...options } = {}) {
      const form = body instanceof FormData;
      return fetch(`${url}${path}`, {
        ...options,
        method: body ? 'POST' : 'GET',
        body: body && (form ? body : JSON.stringify(body)),
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body && !form && { 'Content-Type': 'application/json' }),
        },
      });
    }
    const response = (path, options) => request(`/api${path}`, options);
    async function successData(result) {
      assert.equal(result.ok, true);
      const { statusCode, success, message, data } = await result.json();
      assert.equal(statusCode, result.status);
      assert.equal(success, true);
      assert.equal(typeof message, 'string');
      return data;
    }
    const json = async (path, options) => successData(await response(path, options));
    const socket = (token) => {
      const client = io(url, { auth: { token }, autoConnect: false, reconnection: false });
      clients.push(client);
      return client;
    };
    const event = (client, name, wait = 2500) =>
      new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), wait);
        client.once(name, (data) => {
          clearTimeout(timeout);
          resolve(data);
        });
      });

    const health = await request('/health');
    assert.equal(health.status, 200);
    assert.match(health.headers.get('X-Request-Id'), /^[\da-f-]{36}$/);
    const unauthorized = await response('/conversations');
    assert.equal(unauthorized.status, 401);
    assert.deepEqual(await unauthorized.json(), {
      statusCode: 401,
      success: false,
      message: 'Please sign in again.',
      data: null,
    });
    const unknown = socket('invalid');
    const rejected = event(unknown, 'connect_error');
    unknown.connect();
    assert.match((await rejected).message, /sign in/i);

    const alex = await json('/auth/demo', { body: { actor: 'alex' } });
    const maya = await json('/auth/demo', { body: { actor: 'maya' } });
    const jordan = await json('/auth/demo', { body: { actor: 'jordan' } });
    assert.equal(jordan.user.id, 'jordan');

    const { conversation } = await json('/conversations', {
      token: alex.token,
      body: { peer: maya.user.id },
    });
    const path = `/conversations/${encodeURIComponent(conversation.id)}`;
    assert.equal((await response(`${path}/messages`, { token: jordan.token })).status, 404);

    const oversizedUpload = new FormData();
    oversizedUpload.set('image', new Blob([Buffer.alloc(5 * 1024 * 1024 + 1)]), 'oversized.png');
    const forbiddenUpload = await response(`${path}/messages`, {
      token: jordan.token,
      body: oversizedUpload,
    });
    assert.equal(forbiddenUpload.status, 404);
    const rejectedUpload = await response(`${path}/messages`, {
      token: alex.token,
      body: oversizedUpload,
    });
    assert.equal(rejectedUpload.status, 413);
    assert.deepEqual(await rejectedUpload.json(), {
      statusCode: 413,
      success: false,
      message: 'Images can be up to 5 MB.',
      data: null,
    });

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
    const requests = await Promise.all(
      Array.from({ length: 2 }, () => response(`${path}/messages`, { token: alex.token, body })),
    );
    assert.deepEqual(requests.map(({ status }) => status).sort(), [200, 201]);
    const [{ message }, retry] = await Promise.all(requests.map(successData));
    assert.equal(retry.message.id, message.id);
    assert.equal((await received).id, message.id);
    const read = event(alexSocket, 'read');
    await json(`${path}/read`, { token: maya.token, body: { messageId: message.id } });
    assert.equal((await read).user, maya.user.id);

    // A read request for a message that is no longer the newest still marks
    // that message read, but not the one that arrived after it.
    const send = async (text) =>
      (await json(`${path}/messages`, { token: alex.token, body: { text, clientId: randomUUID() } }))
        .message;
    const seen = await send('Seen before the next one arrived');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await send('Arrived while the read request was in flight');
    const receipt = await json(`${path}/read`, { token: maya.token, body: { messageId: seen.id } });
    assert.equal(receipt.readAt, seen.createdAt);
    const mayaRooms = (await json('/conversations', { token: maya.token })).conversations;
    assert.equal(mayaRooms.find((room) => room.id === conversation.id).unread, true);
    const unknownRead = await json(`${path}/read`, { token: maya.token, body: { messageId: 'missing' } });
    assert.equal(unknownRead.readAt, null);

    mayaSocket.disconnect();
    const image = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=',
      'base64',
    );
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
    assert.equal(
      (await response(`/images/${attached.image.id}`, { token: jordan.token })).status,
      404,
    );

    const expiredSoon = socket(
      jwt.sign({}, chat.config.secret, {
        subject: alex.user.id,
        expiresIn: '3s',
        algorithm: 'HS256',
      }),
    );
    const expires = event(expiredSoon, 'disconnect', 4500);
    const connected = event(expiredSoon, 'connect');
    expiredSoon.connect();
    await connected;
    assert.equal(await expires, 'io server disconnect');
  },
);
