import { randomUUID } from 'node:crypto';

export function demoRepositories() {
  const accounts = new Map();
  const rooms = new Map();
  const threads = new Map();
  const attachments = new Map();
  const people = [
    { _id: 'alex', name: 'Alex Morgan', color: 'violet' },
    { _id: 'maya', name: 'Maya Patel', color: 'rose' },
    { _id: 'jordan', name: 'Jordan Lee', color: 'teal' },
    { _id: 'sam', name: 'Sam Rivera', color: 'amber' },
  ];
  for (const person of people)
    accounts.set(person._id, { ...person, email: `${person._id}@example.test` });

  function ensure(id, members) {
    if (!rooms.has(id)) {
      rooms.set(id, { _id: id, members, read: {}, updatedAt: new Date() });
      threads.set(id, []);
    }
    return rooms.get(id);
  }

  function byClientId(id, sender, clientId) {
    return threads.get(id).find((item) => item.sender === sender && item.clientId === clientId);
  }

  function addMessage(data) {
    const existing = byClientId(data.conversation, data.sender, data.clientId);
    if (existing) return { item: existing, created: false };
    const { image, ...fields } = data;
    const item = { ...fields, _id: randomUUID() };
    if (image) {
      const { bytes, ...metadata } = image;
      item.image = metadata;
      attachments.set(metadata.id, { conversation: data.conversation, type: metadata.type, bytes });
    }
    threads.get(data.conversation).push(item);
    return { item, created: true };
  }

  const past = (minutes) => new Date(Date.now() - minutes * 60_000);
  function seed(first, second, entries) {
    const members = [first, second].sort();
    const room = ensure(members.join(':'), members);
    for (const [sender, text, minutes] of entries) {
      const createdAt = past(minutes);
      addMessage({ conversation: room._id, sender, text, clientId: randomUUID(), createdAt });
      room.updatedAt = createdAt;
    }
    for (const member of members) room.read[member] = past(0);
  }
  seed('alex', 'sam', [['sam', 'Just sent you the updated notes.', 1440]]);
  seed('alex', 'jordan', [['jordan', 'Sounds good, see you tomorrow!', 62]]);
  seed('alex', 'maya', [
    ['maya', 'Hey Alex! Did you get a chance to look at the new designs?', 26],
    ['alex', 'Just opened them. The new layout looks much cleaner.', 24],
    ['maya', 'Thanks! I simplified the navigation and gave the main content some more room.', 23],
    ['alex', 'It works really well. Want to do a quick review together later?', 21],
    ['maya', 'Absolutely! How about 3 PM?', 19],
  ]);

  const allRooms = (viewer) => [...rooms.values()].filter((room) => room.members.includes(viewer));
  return {
    users: {
      byId: (id) => accounts.get(id),
      people: (viewer, search) =>
        [...accounts.values()]
          .filter(
            (account) =>
              account._id !== viewer && account.name.toLowerCase().includes(search.toLowerCase()),
          )
          .slice(0, 30),
    },
    messaging: {
      ensure,
      byId: (id) => rooms.get(id),
      forUser: (viewer) =>
        allRooms(viewer)
          .sort((first, second) => second.updatedAt - first.updatedAt)
          .slice(0, 100),
      peerIds: (viewer) => [...new Set(allRooms(viewer).flatMap((room) => room.members))],
      latest: (id) => threads.get(id).at(-1),
      inConversation: (id, messageId) => threads.get(id).find((item) => item._id === messageId),
      history(id, before) {
        const list = threads.get(id);
        const end = before ? list.findIndex((item) => item._id === before) : list.length;
        return end < 0 ? [] : list.slice(Math.max(0, end - 41), end);
      },
      byClientId,
      addMessage,
      touch(id, at) {
        const room = rooms.get(id);
        if (at > room.updatedAt) room.updatedAt = at;
      },
      markRead(id, viewer, at) {
        const room = rooms.get(id);
        if (room.read[viewer] && at <= room.read[viewer]) return false;
        room.read[viewer] = at;
        return true;
      },
      findImage(id) {
        const image = attachments.get(id);
        return image ? { conversation: image.conversation, type: image.type } : null;
      },
      readImage: (id) => attachments.get(id)?.bytes,
    },
  };
}
