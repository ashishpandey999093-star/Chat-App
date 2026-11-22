import { Router } from 'express';

export function authRoutes(identity, { demo }) {
  const routes = Router();
  if (demo) {
    routes.post('/demo', async (req, res) => res.json(await identity.demoSession(req.body?.actor)));
  } else {
    routes.post('/firebase', async (req, res) => res.json(await identity.firebaseSession(req.body, req.ip)));
  }
  return routes;
}

export function peopleRoutes(identity) {
  const routes = Router();
  routes.get('/', async (req, res) => res.json({ people: await identity.people(req.auth.userId, req.query.q) }));
  return routes;
}
