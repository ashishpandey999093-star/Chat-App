import { Schema } from 'mongoose';

export function userModel(connection) {
  const schema = new Schema({
    _id: String,
    email: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    color: { type: String, required: true },
    firebaseUid: { type: String, unique: true, sparse: true },
    password: { type: String, select: false, required() { return !this.firebaseUid; } },
  });
  return connection.model('User', schema);
}
