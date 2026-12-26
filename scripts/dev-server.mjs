// Local test server: the website plus the same server functions Netlify runs.
//   npm run dev   then open http://localhost:8888
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from './build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

export async function startServer({ port, outDir, quiet = false } = {}) {
  let site = await build({ outDir, quiet }); // also loads .env
  port ??= Number(process.env.PORT) || 8888;

  const routes = new Map();
  for (const name of ['enquiry', 'media', 'notify']) {
    const module = await import(pathToFileURL(join(root, 'netlify/functions', `${name}.mjs`)).href);
    routes.set(module.config.path, module.default);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const handler = routes.get(url.pathname);
      if (handler) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 100_000) { res.writeHead(413).end(); return; }
          chunks.push(chunk);
        }
        const request = new Request(url, {
          method: req.method, headers: req.headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
        });
        const response = await handler(request, { ip: req.socket.remoteAddress });
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }

      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      else if (pathname === '/admin') pathname = '/admin.html';
      const base = resolve(site.outDir);
      let file = resolve(base, `.${pathname}`);
      let status = 200;
      const found = file.startsWith(base + sep) && !pathname.startsWith('/_') && (await stat(file).catch(() => null))?.isFile();
      if (!found) { file = join(base, '404.html'); status = 404; }
      res.writeHead(status, {
        'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
        ...site.headers['/*'], ...site.headers[pathname],
        'Cache-Control': 'no-store',
      });
      res.end(await readFile(file));
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end('Server error');
    }
  });

  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, done); });
  return {
    server,
    port: server.address().port,
    rebuild: async () => { site = await build({ outDir, quiet: true }); },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const app = await startServer();
    console.log(`\n  Website:   http://localhost:${app.port}\n  Dashboard: http://localhost:${app.port}/admin.html\n\nSaving a file in public/ rebuilds the site (refresh the browser).\nRestart after changing .env or server functions. Press Ctrl+C to stop.`);
    let timer;
    watch(join(root, 'public'), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => app.rebuild().then(() => console.log('Rebuilt.')).catch((e) => console.error(e.message)), 200);
    });
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'That port is busy. Close the other program or set PORT=3000.' : error.message);
    process.exit(1);
  }
}
