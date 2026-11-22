import cors from 'cors';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { MulterError } from 'multer';
import { authRoutes, peopleRoutes } from './modules/identity/identity.routes.js';
import { authenticate } from './modules/identity/session.service.js';
import { messagingRoutes } from './modules/messaging/messaging.routes.js';
import { AppError } from './shared/errors.js';

export function createApp({ config, ready, identity, sessions, conversations, messages }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(cors({ origin: config.origins, exposedHeaders: ['X-Request-Id'] }));
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    next();
  });
  app.get('/health', (_req, res) => {
    const available = ready();
    res.set('Cache-Control', 'no-store').status(available ? 200 : 503).json({ status: available ? 'ready' : 'unavailable' });
  });

  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '32kb' }));
  api.get('/info', (_req, res) => res.json({ demo: config.demo }));
  api.use('/auth', authRoutes(identity, config));
  api.use(authenticate(sessions));
  api.use('/people', peopleRoutes(identity));
  api.use(messagingRoutes({ conversations, messages }));
  app.use('/api', api);
  app.use((_req, _res, next) => next(new AppError(404, 'That page could not be found.')));
  app.use(errorResponse);
  return app;
}

function errorResponse(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = 500;
  let message = 'Something went wrong. Please try again.';
  if (error.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Images can be up to 5 MB.';
  } else if (error instanceof MulterError) {
    status = 400;
    message = 'Attach one valid image.';
  } else if (error instanceof AppError) {
    status = error.status;
    message = error.message;
  } else if (error.type === 'entity.too.large') {
    status = 413;
    message = 'The request is too large.';
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    message = 'The request body must be valid JSON.';
  }
  if (status >= 500) console.error('Request failed:', { requestId: req.requestId, error: error.name, code: error.code });
  res.status(status).json({ error: message });
}
