import { Router } from 'express';

export function authRoutes(controller, { demo }) {
  const routes = Router();
  if (demo) {
    routes.post('/demo', controller.signInDemo);
  } else {
    routes.post('/firebase', controller.signInWithFirebase);
  }
  return routes;
}

export function peopleRoutes(controller) {
  const routes = Router();
  routes.get('/', controller.listPeople);
  return routes;
}
