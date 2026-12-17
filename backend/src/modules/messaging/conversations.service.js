import { AppError } from '../../shared/errors.js';
import { text } from '../../shared/input.js';
import { messageView } from './message-view.js';

export function createConversations({ repository, identity, presence }) {
  async function member(id, viewer) {
    const room = await repository.byId(id);
    if (!room?.members.includes(viewer)) throw new AppError(404, 'Conversation not found.');

    return room;
  }

  async function describe(room, viewer, peer) {
    const other = room.members.find((id) => id !== viewer);
    const [person, latest] = await Promise.all([
      peer ?? identity.findUser(other),
      repository.latest(room._id),
    ]);
    if (!person) return null;

    const read = room.read?.[viewer];
    return {
      id: room._id,
      peer: person,
      updatedAt: latest?.createdAt > room.updatedAt ? latest.createdAt : room.updatedAt,
      online: presence.has(other),
      last: latest ? messageView(latest) : null,
      readAt: read || null,
      peerReadAt: room.read?.[other] || null,
      unread: Boolean(latest && latest.sender !== viewer && (!read || latest.createdAt > read)),
    };
  }

  return {
    member,

    async peers(viewer) {
      return (await repository.peerIds(viewer)).filter((person) => person !== viewer);
    },

    async list(viewer) {
      const rooms = await repository.forUser(viewer);
      return (await Promise.all(rooms.map((room) => describe(room, viewer)))).filter(Boolean);
    },

    async open(viewer, target) {
      const peerId = text(target);
      if (!peerId || peerId.length > 36 || peerId === viewer)
        throw new AppError(404, 'This person is unavailable.');

      const peer = await identity.findUser(peerId);
      if (!peer) throw new AppError(404, 'This person is unavailable.');

      const members = [viewer, peerId].sort();
      const room = await repository.ensure(members.join(':'), members);
      return describe(room, viewer, peer);
    },
  };
}
