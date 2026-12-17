import { sendApiResponse } from '../../shared/api-response.js';

export function createMessagingController({ conversations, messages }) {
  return {
    async listConversations(req, res) {
      const items = await conversations.list(req.auth.userId);
      return sendApiResponse(res, 200, { conversations: items }, 'Conversations loaded.');
    },

    async openConversation(req, res) {
      const conversation = await conversations.open(req.auth.userId, req.body?.peer);
      return sendApiResponse(res, 200, { conversation }, 'Conversation opened.');
    },

    async listMessages(req, res) {
      const history = await messages.history(req.params.id, req.auth.userId, req.query.before);
      return sendApiResponse(res, 200, history, 'Messages loaded.');
    },

    async sendMessage(req, res) {
      const { status, message } = await messages.send(
        req.conversation,
        req.auth.userId,
        req.body,
        req.file,
      );
      const description = status === 201 ? 'Message sent.' : 'Message already saved.';
      return sendApiResponse(res, status, { message }, description);
    },

    async markRead(req, res) {
      const receipt = await messages.markRead(req.params.id, req.auth.userId, req.body?.messageId);
      return sendApiResponse(res, 200, receipt, 'Read receipt processed.');
    },

    async downloadImage(req, res) {
      const image = await messages.image(req.params.id, req.auth.userId);
      return res.set('X-Content-Type-Options', 'nosniff').type(image.type).send(image.bytes);
    },
  };
}
