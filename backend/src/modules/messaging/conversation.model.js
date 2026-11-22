import { Schema } from 'mongoose';

export function conversationModel(connection) {
  const schema = new Schema({
    _id: String,
    members: { type: [String], required: true },
    updatedAt: { type: Date, required: true },
    read: { type: Map, of: Date, default: {} },
  }).index({ members: 1, updatedAt: -1 });
  return connection.model('Conversation', schema);
}
