import { isObjectIdOrHexString } from 'mongoose';
import { conversationModel } from './conversation.model.js';
import { legacyImageModel } from './legacy-image.model.js';
import { messageModel } from './message.model.js';

export function mongoMessaging(connection) {
  const Conversation = conversationModel(connection);
  const Message = messageModel(connection);
  const LegacyImage = legacyImageModel(connection);

  function byClientId(conversation, sender, clientId) {
    return Message.findOne({ conversation, sender, clientId }).lean();
  }

  return {
    init: () => Promise.all([Conversation.init(), Message.init()]),
    ensure(id, members) {
      return Conversation.findOneAndUpdate({ _id: id }, {
        $setOnInsert: { members, updatedAt: new Date() },
      }, { upsert: true, new: true }).lean();
    },
    byId: (id) => Conversation.findById(id).lean(),
    forUser: (viewer) => Conversation.find({ members: viewer }).sort({ updatedAt: -1 }).limit(100).lean(),
    peerIds: (viewer) => Conversation.distinct('members', { members: viewer }),
    latest: (id) => Message.findOne({ conversation: id }).sort({ _id: -1 }).lean(),
    async history(id, before) {
      if (before && !isObjectIdOrHexString(before)) return [];
      return (await Message.find({ conversation: id, ...(before && { _id: { $lt: before } }) })
        .sort({ _id: -1 }).limit(41).lean()).reverse();
    },
    byClientId,
    async addMessage(data) {
      let item;
      try {
        item = await Message.create(data);
      } catch (error) {
        if (error.code !== 11000) throw error;
        const existing = await byClientId(data.conversation, data.sender, data.clientId);
        if (!existing) throw error;
        return { item: existing, created: false };
      }
      return { item, created: true };
    },
    touch: (id, at) => Conversation.updateOne({ _id: id }, { $max: { updatedAt: at } }),
    async markRead(id, viewer, at) {
      const result = await Conversation.updateOne({ _id: id }, { $max: { [`read.${viewer}`]: at } });
      return result.modifiedCount > 0;
    },
    async findImage(id) {
      const match = await Message.findOne({ 'image.id': id }).select('conversation image.type').lean();
      if (match) return { conversation: match.conversation, type: match.image.type, messageId: match._id };
      const legacy = await LegacyImage.findById(id).select('conversation type').lean();
      return legacy ? { conversation: legacy.conversation, type: legacy.type } : null;
    },
    async readImage(id, metadata) {
      if (metadata.messageId) {
        const item = await Message.findById(metadata.messageId).select('image.bytes').exec();
        if (item?.image?.bytes) return item.image.bytes;
      }
      const legacy = await LegacyImage.findOne({ _id: id, conversation: metadata.conversation }).select('bytes').exec();
      return legacy?.bytes;
    },
  };
}
