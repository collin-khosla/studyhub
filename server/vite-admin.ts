import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Connect, type Plugin } from 'vite';
import { createAdminHandler, problemWith, type AdminEnv } from '../api/admin.ts';

const NAMES = ['STUDYHUB_ADMIN_PASSWORD', 'STUDYHUB_ADMIN_SESSION_SECRET'] as const;

/** Passes a Node request to a handler written for the web's Request and Response. */
const serve = (handle: (r: Request) => Promise<Response>) => async (req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size <= 4096) chunks.push(c as Buffer); }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !k.startsWith(':')) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);
  const answer = await handle(new Request(`http://${req.headers.host ?? 'localhost'}/api/admin${(req.url ?? '').replace(/^[^?]*/, '')}`, { method: req.method, headers, body }));
  res.statusCode = answer.status;
  answer.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await answer.arrayBuffer()));
};

/**
 * Runs the console's sign-in inside `npm run dev` and `npm run preview`, with the same code as the deployed function.
 * The two values come from the environment or from .env.local, and stay in this process: Vite only
 * puts names that start with VITE_ into the page, and these don't.
 */
export const adminApi = (): Plugin => {
  let values: AdminEnv = {};
  const mount = (app: Connect.Server) => {
    const handle = serve(createAdminHandler({ env: () => values, secure: false }));
    app.use('/api/admin', (req, res, next) => { handle(req, res).catch(next); });
    // Without this, a mistyped address would answer with the app's own page.
    app.use('/api', (_req, res) => { res.statusCode = 404; res.end(); });
  };
  return {
    name: 'studyhub-admin-api',
    config(_config, { mode }) {
      const all = loadEnv(mode, process.cwd(), '');
      if (NAMES.some((n) => all[`VITE_${n}`])) throw new Error('The admin password and secret must not start with VITE_. That would publish them in the page.');
      values = Object.fromEntries(NAMES.map((n) => [n, all[n]]));
    },
    configureServer(server) {
      mount(server.middlewares);
      if (problemWith(values)) server.config.logger.info('  Creator console: sign-in is off. Copy .env.example to .env.local and fill it in to turn it on.');
    },
    configurePreviewServer(server) { mount(server.middlewares); },
  };
};
