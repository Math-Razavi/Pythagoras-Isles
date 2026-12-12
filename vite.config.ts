import { defineConfig, type Plugin } from 'vite';
import { readdirSync, statSync, existsSync, watch, createReadStream } from 'node:fs';
import { join, relative, sep, extname, resolve } from 'node:path';

const root = import.meta.dirname;
const pub = join(root, 'public');

function listFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const p = join(d, name);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p);
      else if (st.size > 0) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

function manifest(): string {
  return JSON.stringify({
    generated: new Date().toISOString(),
    assets: listFiles(join(pub, 'assets')),
  });
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function serveArt(req: { url?: string; method?: string }, res: import('node:http').ServerResponse, next: () => void) {
  const url = req.url ? req.url.split('?')[0] : '';
  const m = /^\/assets\/(.+)$/.exec(url);
  if (!m || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
  let rel: string;
  try { rel = decodeURIComponent(m[1]); } catch { rel = ''; }
  const base = join(pub, 'assets');
  const file = resolve(base, rel);
  let st;
  if (rel && file.startsWith(base + sep)) try { st = statSync(file); } catch {}
  res.setHeader('Cache-Control', 'no-cache');
  if (!st || !st.isFile()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(`not found: ${url}`);
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Content-Length', String(st.size));
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

function assetManifest(): Plugin {
  return {
    name: 'pythagoras-asset-manifest',
    configureServer(server) {
      if (process.env.VITEST) return;
      const dir = join(pub, 'assets');
      if (existsSync(dir)) {
        let pending = new Set<string>();
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          const w = watch(dir, { recursive: true }, (_ev, file) => {
            if (!file || file.startsWith('.')) return;
            pending.add(String(file).split(sep).join('/'));
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              const paths = [...pending];
              pending = new Set();
              server.ws.send({ type: 'custom', event: 'pythagoras:assets', data: { paths } });
            }, 400);
          });
          w.unref();
          const close = server.close.bind(server);
          server.close = async () => { w.close(); if (timer) clearTimeout(timer); return close(); };
        } catch {}
      }
      server.middlewares.use((req, res, next) => serveArt(req, res, next));
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.split('?')[0] === '/__assets.json') {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(manifest());
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '__assets.json', source: manifest() });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [assetManifest()],
  server: {
    host: '127.0.0.1',
    port: 5210,
    strictPort: true,
    watch: { ignored: ['**/public/assets/**', '**/art-src/**', '**/preview/**', '**/tools/**'] },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: '_app',
    assetsInlineLimit: 0,
    sourcemap: true,
  },
  test: {
    include: ['src/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
} as any);
