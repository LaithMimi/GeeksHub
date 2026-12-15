/**
 * Vercel project config (replaces vercel.json).
 *
 * PRA-007: preview deployments must not read/write production data. Production
 * builds proxy /api/v1 to the production Render service; every other
 * environment proxies to STAGING_API_URL (a Render staging service backed
 * by a Neon branch). Set STAGING_API_URL in the Vercel project for the
 * Preview environment.
 */
import { deploymentEnv, routes, type VercelConfig } from '@vercel/config/v1';

// Render web service (render.yaml). PRODUCTION_API_URL in Vercel overrides it.
const PRODUCTION_API =
  process.env.PRODUCTION_API_URL?.replace(/\/$/, '') ?? 'https://geekshub-api.onrender.com';

const isProduction = process.env.VERCEL_ENV === 'production';
const stagingApi = process.env.STAGING_API_URL?.replace(/\/$/, '');

if (!isProduction && !stagingApi) {
  console.warn(
    '[vercel.ts] STAGING_API_URL is not set: this non-production deployment will proxy to the PRODUCTION backend.',
  );
}

const apiOrigin = isProduction ? PRODUCTION_API : (stagingApi ?? PRODUCTION_API);

const config: VercelConfig = {
  // `routes` (not `rewrites`): a rewrite that sets request headers compiles to a
  // src/dest route with transforms, and Vercel forbids mixing the two formats.
  routes: [
    // X-Proxy-Secret proves to the backend that the request came through this
    // proxy (server/proxy_guard.py). deploymentEnv resolves at request time, so
    // the secret never lands in build output. Set PROXY_SHARED_SECRET in Vercel
    // (Production + Preview) and the same value on the matching Render service.
    // "set" also overwrites any x-proxy-secret a client sends.
    routes.rewrite('/api/v1/:path*', `${apiOrigin}/api/v1/:path*`, {
      requestHeaders: { 'x-proxy-secret': deploymentEnv('PROXY_SHARED_SECRET') },
    }),
    // Serve real files (assets, robots.txt, legal pages) before the SPA fallback,
    // matching what `rewrites` did implicitly.
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/index.html' },
  ],
};

export default config;
