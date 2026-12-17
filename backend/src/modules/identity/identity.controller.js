import { sendApiResponse } from '../../shared/api-response.js';

export function createIdentityController(identity) {
  return {
    async signInDemo(req, res) {
      const session = await identity.demoSession(req.body?.actor);
      return sendApiResponse(res, 200, session, 'Signed in.');
    },

    async signInWithFirebase(req, res) {
      const session = await identity.firebaseSession(req.body, req.ip);
      return sendApiResponse(res, 200, session, 'Signed in.');
    },

    async listPeople(req, res) {
      const people = await identity.people(req.auth.userId, req.query.q);
      return sendApiResponse(res, 200, { people }, 'People loaded.');
    },
  };
}
