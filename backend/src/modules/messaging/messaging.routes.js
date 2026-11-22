import { Router } from 'express';
import multer from 'multer';
import { imageLimit } from './messages.service.js';

const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: imageLimit, files: 1, fields: 3, fieldSize: 5000 },
});

export function messagingRoutes({ conversations, messages }) {
  const router = Router();
  router.get('/conversations', async (req, res) => {
    res.json({ conversations: await conversations.list(req.auth.userId) });
  });
  router.post('/conversations', async (req, res) => {
    res.json({ conversation: await conversations.open(req.auth.userId, req.body?.peer) });
  });
  router.get('/conversations/:id/messages', async (req, res) => {
    res.json(await messages.history(req.params.id, req.auth.userId, req.query.before));
  });
  router.post('/conversations/:id/messages', async (req, _res, next) => {
    req.conversation = await messages.prepare(req.params.id, req.auth.userId);
    next();
  }, upload.single('image'), async (req, res) => {
    const result = await messages.send(req.conversation, req.auth.userId, req.body, req.file);
    res.status(result.status).json({ message: result.message });
  });
  router.post('/conversations/:id/read', async (req, res) => {
    res.json(await messages.markRead(req.params.id, req.auth.userId, req.body?.messageId));
  });
  router.get('/images/:id', async (req, res) => {
    const image = await messages.image(req.params.id, req.auth.userId);
    res.set('X-Content-Type-Options', 'nosniff').type(image.type).send(image.bytes);
  });
  return router;
}
