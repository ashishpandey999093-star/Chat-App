import { randomUUID } from 'node:crypto';
import { userModel } from './user.model.js';

export function mongoUsers(connection) {
  const User = userModel(connection);
  return {
    init: () => User.init(),
    async addUser(user) {
      return (await User.create({ ...user, _id: randomUUID() })).toObject();
    },
    byEmail: (email) => User.findOne({ email }).select('+password').lean(),
    byId: (id) => User.findById(id).lean(),
    byFirebaseUid: (firebaseUid) => User.findOne({ firebaseUid }).lean(),
    linkFirebase(id, firebaseUid) {
      return User.findOneAndUpdate({ _id: id, firebaseUid: { $exists: false } }, {
        $set: { firebaseUid }, $unset: { password: '' },
      }, { new: true }).lean();
    },
    people(viewer, search) {
      const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return User.find({ _id: { $ne: viewer }, ...(search && { name: new RegExp(literal, 'i') }) })
        .sort({ name: 1 }).limit(30).lean();
    },
  };
}
