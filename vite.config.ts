import { defineConfig, type Plugin } from 'vite';

const BUILD_VERSION = String(Date.now());

function emitVersionPlugin(): Plugin {
  const payload = JSON.stringify({ version: BUILD_VERSION });

  return {
    name: 'emit-version',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload,
      });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0];
        if (pathname === '/version.json') {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(payload);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  server: {
    host: true,
  },
  define: {
    __APP_VERSION__: JSON.stringify(BUILD_VERSION),
  },
  plugins: [emitVersionPlugin()],
});
