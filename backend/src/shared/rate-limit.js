import { AppError } from './errors.js';

const increment = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return count
`;

export function redisCounter(redis) {
  return (key, seconds) => redis.eval(increment, 1, `relay:limit:${key}`, seconds);
}

export function rateLimits(count) {
  return {
    async enforce(action, subject, maximum, seconds) {
      if ((await count(`${action}:${subject}`, seconds)) > maximum) {
        throw new AppError(429, 'Too many attempts. Please try again later.');
      }
    },
  };
}
