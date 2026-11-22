import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), {
    name: 'firebase-localhost',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const host = /^127\.0\.0\.1(?::(\d+))?$/.exec(request.headers.host ?? '');
        const isPage = ['GET', 'HEAD'].includes(request.method) && request.headers.accept?.includes('text/html');
        if (!host || !isPage || !request.url?.startsWith('/')) return next();

        // Firebase authorizes the page's hostname before opening the Google popup.
        const port = host[1] ? `:${host[1]}` : '';
        response.writeHead(307, { Location: `http://localhost${port}${request.url}`, 'Cache-Control': 'no-store' });
        response.end();
      });
    },
  }],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/socket.io': { target: 'http://127.0.0.1:4000', ws: true },
    },
  },
});
