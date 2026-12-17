import { Schema } from 'mongoose';

export function userModel(connection) {
  const schema = new Schema({
    _id: String,
    email: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    color: { type: String, required: true },
    firebaseUid: { type: String, required: true, unique: true },
  });
  return connection.model('User', schema);
}
