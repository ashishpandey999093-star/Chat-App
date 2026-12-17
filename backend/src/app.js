import cors from 'cors';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { authenticate } from './modules/identity/authenticate.middleware.js';
import { createIdentityController } from './modules/identity/identity.controller.js';
import { authRoutes, peopleRoutes } from './modules/identity/identity.routes.js';
import { messagingRoutes } from './modules/messaging/messaging.routes.js';
import { sendApiResponse } from './shared/api-response.js';
import { errorHandler } from './shared/error.middleware.js';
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
    res
      .set('Cache-Control', 'no-store')
      .status(available ? 200 : 503)
      .json({ status: available ? 'ready' : 'unavailable' });
  });

  const api = express.Router();
  const identityController = createIdentityController(identity);

  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '32kb' }));

  api.get('/info', (_req, res) =>
    sendApiResponse(res, 200, { demo: config.demo }, 'App info loaded.'),
  );
  api.use('/auth', authRoutes(identityController, config));

  api.use(authenticate(sessions));
  api.use('/people', peopleRoutes(identityController));
  api.use(messagingRoutes({ conversations, messages }));

  app.use('/api', api);
  app.use((_req, _res, next) => next(new AppError(404, 'That page could not be found.')));
  app.use(errorHandler);

  return app;
}
