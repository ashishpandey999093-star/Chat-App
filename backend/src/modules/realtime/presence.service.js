export function createPresence() {
  const connectionsByUser = new Map();

  return {
    has(userId) {
      return connectionsByUser.has(userId);
    },

    join(userId) {
      const count = (connectionsByUser.get(userId) || 0) + 1;
      connectionsByUser.set(userId, count);
      return count === 1;
    },

    leave(userId) {
      const count = (connectionsByUser.get(userId) || 1) - 1;
      if (count > 0) connectionsByUser.set(userId, count);
      else connectionsByUser.delete(userId);
      return count === 0;
    },
  };
}
