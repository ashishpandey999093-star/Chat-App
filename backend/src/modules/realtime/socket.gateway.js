import { Server } from 'socket.io';

const roomFor = (id) => `user:${id}`;

export function createPresence() {
  const sockets = new Map();
  return {
    has: (id) => sockets.has(id),
    join(id) {
      const count = (sockets.get(id) || 0) + 1;
      sockets.set(id, count);
      return count === 1;
    },
    leave(id) {
      const count = (sockets.get(id) || 1) - 1;
      if (count) sockets.set(id, count);
      else sockets.delete(id);
      return count === 0;
    },
  };
}

export function bindRealtime(server, { origins, identity, sessions, conversations, presence, events }) {
  const io = new Server(server, {
    cors: { origin: origins },
    allowRequest: (request, accept) => accept(null, !request.headers.origin || origins.includes(request.headers.origin)),
  });

  function publish(name) {
    return (members, payload) => io.to(members.map(roomFor)).emit(name, payload);
  }
  const message = publish('message');
  const read = publish('read');
  events.on('message', message);
  events.on('read', read);

  io.use(async (socket, next) => {
    try {
      const auth = sessions.verify(socket.handshake.auth?.token);
      if (!await identity.findUser(auth.userId)) return next(new Error('Please sign in again.'));
      socket.data.auth = auth;
      next();
    } catch {
      next(new Error('Please sign in again.'));
    }
  });

  async function sendPresence(id, online) {
    const peers = await conversations.peers(id);
    if (peers.length && presence.has(id) === online) io.to(peers.map(roomFor)).emit('presence', { user: id, online });
  }

  io.on('connection', (socket) => {
    const { userId, expiresAt } = socket.data.auth;
    socket.join(roomFor(userId));
    if (presence.join(userId)) sendPresence(userId, true).catch(console.error);
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt - Date.now()));
    expiry.unref();

    let lastActive = 0;
    let lastInactive = 0;
    socket.on('typing', async (payload) => {
      if (typeof payload?.conversation !== 'string' || typeof payload?.active !== 'boolean' || payload.conversation.length > 80) return;
      const now = Date.now();
      if (now - (payload.active ? lastActive : lastInactive) < 300) return;
      if (payload.active) lastActive = now;
      else lastInactive = now;
      try {
        const room = await conversations.member(payload.conversation, userId);
        const peer = room.members.find((id) => id !== userId);
        io.to(roomFor(peer)).emit('typing', { conversation: room._id, user: userId, active: payload.active });
      } catch (error) {
        if (error.status !== 404) console.error(error);
      }
    });
    socket.on('disconnect', () => {
      clearTimeout(expiry);
      if (presence.leave(userId)) sendPresence(userId, false).catch(console.error);
    });
  });

  return {
    async close() {
      events.off('message', message);
      events.off('read', read);
      await new Promise((resolve) => io.close(resolve));
    },
  };
}
