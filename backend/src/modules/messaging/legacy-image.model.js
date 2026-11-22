import { Schema } from 'mongoose';

// Older messages stored their attachments in a separate collection.
export function legacyImageModel(connection) {
  return connection.model('Image', new Schema({
    _id: String, conversation: String, name: String, type: String, bytes: { type: Buffer, select: false },
  }), 'images');
}
