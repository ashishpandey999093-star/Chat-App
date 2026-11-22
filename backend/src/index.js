import { once } from 'node:events';
import { createChat } from './runtime.js';

const demo = process.argv.includes('--demo');
const chat = await createChat({ demo });
const { host, port } = chat.config;

try {
  chat.server.listen(port, host);
  await once(chat.server, 'listening');
  console.log(`Chat API listening on port ${port}${demo ? ' (local demo)' : ''}`);
} catch (error) {
  await chat.close();
  throw error;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    const deadline = setTimeout(() => process.exit(1), 20000);
    deadline.unref();
    await chat.close();
    clearTimeout(deadline);
  });
}
