import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const authHeaders: Record<string, string> = {};
  if (env.FOOTBALL_DATA_TOKEN) authHeaders['X-Auth-Token'] = env.FOOTBALL_DATA_TOKEN;

  return {
    plugins: [
      react(),
      {
        name: 'local-api-handlers',
        configureServer(server) {
          const adaptAndCall = (modulePath: string) => async (req: any, res: any) => {
            try {
              const parsedUrl = new URL(req.url || '/', 'http://localhost');
              req.query = Object.fromEntries(parsedUrl.searchParams.entries());
              if (req.method === 'POST' && req.body === undefined) {
                const chunks: Buffer[] = [];
                let total = 0;
                await new Promise<void>((resolve, reject) => {
                  req.on('data', (chunk: Buffer) => {
                    total += chunk.length;
                    if (total > 512 * 1024) {
                      reject(new Error('Body too large'));
                      return;
                    }
                    chunks.push(chunk);
                  });
                  req.on('end', () => resolve());
                  req.on('error', reject);
                });
                const raw = Buffer.concat(chunks).toString('utf8');
                try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
              }
              res.status = (code: number) => {
                res.statusCode = code;
                return res;
              };
              res.json = (payload: any) => {
                if (!res.headersSent) {
                  res.setHeader('Content-Type', 'application/json; charset=utf-8');
                }
                res.end(JSON.stringify(payload));
              };
              const mod = await import(/* @vite-ignore */ modulePath);
              await mod.default(req, res);
            } catch (e) {
              if (!res.headersSent && !res.writableEnded) {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: String(e) }));
              }
            }
          };

          server.middlewares.use('/api/5tv', adaptAndCall('./api/5tv.js'));
          server.middlewares.use('/api/hires-stream', adaptAndCall('./api/hires-stream.js'));
          server.middlewares.use('/api/soundcloud', adaptAndCall('./api/soundcloud.js'));
          server.middlewares.use('/api/stream', adaptAndCall('./api/stream.js'));
          server.middlewares.use('/api/anilist', adaptAndCall('./api/anilist.js'));
          server.middlewares.use('/api/youtubei', adaptAndCall('./api/youtubei.js'));
          server.middlewares.use('/api/paxsenix-lyrics', adaptAndCall('./api/paxsenix-lyrics.js'));
          server.middlewares.use('/api/better-lyrics', adaptAndCall('./api/better-lyrics.js'));
        },
      },
    ],
    resolve: {
      alias: {
        '@': resolve(__dirname, './'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      proxy: {
        '/api/football-data': {
          target: 'https://api.football-data.org/v4',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/football-data/, ''),
          headers: authHeaders,
        },
      },
    },
    build: {
      target: 'esnext',
      cssMinify: true,
      minify: 'esbuild',
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/')) return 'vendor-firebase';
            if (id.includes('/@supabase/')) return 'vendor-supabase';
            if (id.includes('/shaka-player/')) return 'vendor-shaka';
            if (id.includes('/hls.js/')) return 'vendor-hls';
            if (id.includes('/youtubei.js/')) return 'vendor-youtubei';
            return undefined;
          },
        },
      },
    },
  };
});