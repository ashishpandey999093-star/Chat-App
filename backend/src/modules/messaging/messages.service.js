import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { text } from '../../shared/input.js';
import { messageView } from './message-view.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255]);
export const imageLimit = 5 * 1024 * 1024;

function attachment(file) {
  const bytes = file.buffer;
  let type;

  if (bytes.subarray(0, 8).equals(png)) type = 'image/png';
  else if (bytes.subarray(0, 3).equals(jpeg)) type = 'image/jpeg';
  else if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) type = 'image/gif';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    type = 'image/webp';

  if (!type) throw new AppError(400, 'Use a PNG, JPEG, GIF, or WebP image.');
  return { id: randomUUID(), name: file.originalname.slice(0, 160), type, bytes };
}

export function createMessages({ repository, conversations, limits, events }) {
  async function updateConversation(id, at) {
    try {
      await repository.touch(id, at);
    } catch (error) {
      // The message is already durable. A failed inbox update must not turn a saved send into a failed send.
      console.error('Conversation timestamp update failed:', {
        error: error.name,
        code: error.code,
      });
    }
  }

  return {
    async prepare(conversation, viewer) {
      const room = await conversations.member(conversation, viewer);
      await limits.enforce('message', viewer, 90, 60);
      return room;
    },

    async history(id, viewer, cursor) {
      await conversations.member(id, viewer);
      const items = await repository.history(id, text(cursor));
      const hasMore = items.length > 40;
      return { messages: (hasMore ? items.slice(1) : items).map(messageView), hasMore };
    },

    async send(room, viewer, body, file) {
      const content = text(body?.text);
      const clientId = text(body?.clientId);

      if (!/^[\w-]{8,80}$/.test(clientId)) throw new AppError(400, 'The message ID is missing.');
      if ((!content && !file) || content.length > 4000) {
        throw new AppError(400, 'Enter a message with up to 4,000 characters or attach an image.');
      }

      const existing = await repository.byClientId(room._id, viewer, clientId);
      if (existing) {
        await updateConversation(room._id, existing.createdAt);
        return { status: 200, message: messageView(existing) };
      }

      const { item, created } = await repository.addMessage({
        conversation: room._id,
        sender: viewer,
        text: content,
        clientId,
        image: file ? attachment(file) : undefined,
        createdAt: new Date(),
      });

      const message = messageView(item);
      await updateConversation(room._id, item.createdAt);
      if (created) events.emit('message', room.members, message);
      return { status: created ? 201 : 200, message };
    },

    async markRead(id, viewer, messageId) {
      const room = await conversations.member(id, viewer);
      const latest = await repository.latest(room._id);
      if (!latest || String(latest._id) !== messageId) return { readAt: null };

      const at = latest.createdAt;
      if (await repository.markRead(room._id, viewer, at)) {
        events.emit('read', room.members, { conversation: room._id, user: viewer, at });
      }
      return { readAt: at };
    },

    async image(id, viewer) {
      const metadata = await repository.findImage(id);
      if (!metadata) throw new AppError(404, 'Image not found.');

      await conversations.member(metadata.conversation, viewer);
      const bytes = await repository.readImage(id, metadata);
      if (!bytes) throw new AppError(404, 'Image not found.');
      return { bytes, type: metadata.type };
    },
  };
}
