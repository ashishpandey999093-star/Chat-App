export function messageView(message) {
  return {
    id: String(message._id),
    conversation: message.conversation,
    sender: message.sender,
    text: message.text,
    image: message.image?.id ? { id: message.image.id, name: message.image.name } : null,
    clientId: message.clientId,
    createdAt: message.createdAt,
  };
}
