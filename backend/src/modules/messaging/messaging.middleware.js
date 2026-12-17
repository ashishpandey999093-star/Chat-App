import multer from 'multer';
import { imageLimit } from './messages.service.js';

export function createPrepareSend(messages) {
  return async function prepareSend(req, _res, next) {
    req.conversation = await messages.prepare(req.params.id, req.auth.userId);
    next();
  };
}

export const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: imageLimit, files: 1, fields: 3, fieldSize: 5000 },
}).single('image');
