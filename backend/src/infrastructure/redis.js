import Redis from 'ioredis';

export function redisClient(url) {
  const client = new Redis(url, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    commandTimeout: 8000,
  });
  client.on('error', (error) => console.error('Redis:', error.message));
  return client;
}
