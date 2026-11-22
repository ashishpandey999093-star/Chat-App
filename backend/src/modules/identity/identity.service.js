import { compare } from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { text } from '../../shared/input.js';

const colors = ['violet', 'rose', 'teal', 'amber', 'blue'];

function address(value) {
  const email = text(value).toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, 'Enter a valid email address.');
  }
  return email;
}

function publicUser(user) {
  return { id: user._id, name: user.name, color: user.color };
}

export function createIdentity({ users, sessions, limits, demo, verifyToken }) {
  function session(user) {
    return { user: publicUser(user), token: sessions.issue(user._id) };
  }

  function verifiedSession(user, email) {
    if (user?.email !== email) throw new AppError(403, 'This Firebase identity could not be linked to this chat account.');
    return session(user);
  }

  return {
    async findUser(id) {
      const user = await users.byId(id);
      return user ? publicUser(user) : null;
    },
    async people(viewer, search) {
      return (await users.people(viewer, text(search).slice(0, 40))).map(publicUser);
    },
    async firebaseSession(body, ip) {
      await limits.enforce('google-sign-in', ip, 35, 900);
      const token = text(body?.idToken);
      if (!token || token.length > 8192) throw new AppError(401, 'Sign in with Google first.');
      let claims;
      try {
        claims = await verifyToken(token);
      } catch {
        throw new AppError(401, 'Your Google sign-in expired or could not be verified. Sign in again.');
      }
      if (claims.firebase?.sign_in_provider !== 'google.com' || claims.email_verified !== true || !claims.email) {
        throw new AppError(403, 'Sign in with a Google account that has a verified email address.');
      }
      const email = address(claims.email);
      const firebaseUid = claims.uid;
      if (typeof firebaseUid !== 'string' || !firebaseUid) throw new AppError(401, 'Sign in with Google first.');
      const linked = await users.byFirebaseUid(firebaseUid);
      if (linked) return verifiedSession(linked, email);

      const existing = await users.byEmail(email);
      if (existing?.firebaseUid) return verifiedSession(await users.byFirebaseUid(firebaseUid), email);
      if (existing) {
        const password = body?.previousPassword;
        if (password === undefined) throw new AppError(409, 'Enter your original chat password to keep your existing account.');
        await limits.enforce('link-account', existing._id, 12, 900);
        if (typeof password !== 'string' || Buffer.byteLength(password) > 72 || !existing.password || !await compare(password, existing.password)) {
          throw new AppError(401, 'The original chat password is incorrect.');
        }
      }

      try {
        if (existing) {
          const updated = await users.linkFirebase(existing._id, firebaseUid);
          return verifiedSession(updated ?? await users.byFirebaseUid(firebaseUid), email);
        }
        const name = text(claims.name).slice(0, 40);
        return session(await users.addUser({ email, name: name.length >= 2 ? name : 'Chat user', firebaseUid, color: colors[randomInt(colors.length)] }));
      } catch (error) {
        if (error.code !== 11000) throw error;
        return verifiedSession(await users.byFirebaseUid(firebaseUid), email);
      }
    },
    async demoSession(actor) {
      if (!demo) throw new AppError(404, 'That page could not be found.');
      const account = ['alex', 'maya', 'jordan', 'sam'].includes(actor) ? actor : 'alex';
      return session(await users.byId(account));
    },
  };
}
