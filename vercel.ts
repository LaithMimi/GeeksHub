/**
 * Vercel project config (replaces vercel.json).
 *
 * PRA-007: preview deployments must not read/write production data. Production
 * builds proxy /api/v1 to the production Render service; every other
 * environment proxies to STAGING_API_URL (a Render staging service backed
 * by a Neon branch). Set STAGING_API_URL in the Vercel project for the
 * Preview environment.
 */
import { routes, type VercelConfig } from '@vercel/config/v1';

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
  rewrites: [
    routes.rewrite('/api/v1/:path*', `${apiOrigin}/api/v1/:path*`),
    routes.rewrite('/(.*)', '/index.html'),
  ],
};

export default config;
