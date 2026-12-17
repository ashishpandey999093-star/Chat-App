import { Router } from 'express';
import { createMessagingController } from './messaging.controller.js';
import { createPrepareSend, uploadImage } from './messaging.middleware.js';

export function messagingRoutes({ conversations, messages }) {
  const router = Router();
  const controller = createMessagingController({ conversations, messages });
  const prepareSend = createPrepareSend(messages);

  router.get('/conversations', controller.listConversations);
  router.post('/conversations', controller.openConversation);
  router.get('/conversations/:id/messages', controller.listMessages);
  router.post('/conversations/:id/messages', prepareSend, uploadImage, controller.sendMessage);
  router.post('/conversations/:id/read', controller.markRead);
  router.get('/images/:id', controller.downloadImage);

  return router;
}
