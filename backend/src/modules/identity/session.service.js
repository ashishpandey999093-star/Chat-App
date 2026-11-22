import jwt from 'jsonwebtoken';
import { AppError } from '../../shared/errors.js';

export function createSessions(secret, issuer) {
  const issuerOptions = issuer ? { issuer } : {};
  return {
    issue(userId) {
      return jwt.sign({}, secret, { ...issuerOptions, subject: userId, expiresIn: '7d', algorithm: 'HS256' });
    },
    verify(token) {
      try {
        const claims = jwt.verify(token, secret, { ...issuerOptions, algorithms: ['HS256'] });
        if (typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(claims.exp)) throw new Error('Invalid session claims');
        return { userId: claims.sub, expiresAt: claims.exp * 1000 };
      } catch {
        throw new AppError(401, 'Please sign in again.');
      }
    },
  };
}

export function authenticate(sessions) {
  return (req, _res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.get('Authorization') || '')?.[1];
    req.auth = sessions.verify(token);
    next();
  };
}
