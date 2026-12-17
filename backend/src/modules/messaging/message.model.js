import { Schema } from 'mongoose';

export function messageModel(connection) {
  const attachment = new Schema({

    id: { type: String, required: true },

    name: String,

    type: { type: String, required: true },
    bytes: { type: Buffer, select: false },
  }, { _id: false, id: false });

  const schema = new Schema({
    conversation: { type: String, required: true },
    sender: { type: String, required: true },
    clientId: { type: String, required: true },
    text: String,
    image: attachment,
    createdAt: { type: Date, required: true },
  }).index({ conversation: 1, _id: -1 })
    .index({ conversation: 1, sender: 1, clientId: 1 }, { unique: true })
    .index({ 'image.id': 1 }, { unique: true, sparse: true });


  return connection.model('Message', schema);


}
