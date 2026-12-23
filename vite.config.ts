import path from "path"
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from "@sentry/vite-plugin"
import { resolveBrand } from "./src/config/brandDefaults"

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * Fills the __BRAND_*__ tokens in index.html (title, description, Open Graph)
 * from the white-label config. Link-preview bots don't run JS, so these must
 * be in the served HTML, not set at runtime.
 */
function brandHtml(env: Record<string, string>): Plugin {
  const brand = resolveBrand(env)
  const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${brand.siteUrl}${url.startsWith("/") ? "" : "/"}${url}`)
  const institution = brand.institution.en
  const tokens: Record<string, string> = {
    __BRAND_NAME__: brand.name,
    __BRAND_TITLE__: `${brand.name}: study materials and AI help for ${institution}`,
    __BRAND_DESCRIPTION__: `Course materials, past exams and an AI study assistant for ${institution} students, shared by students.`,
    __BRAND_SITE_URL__: `${brand.siteUrl}/`,
    __BRAND_OG_IMAGE__: absolute(brand.ogImage),
    __BRAND_THEME_COLOR__: brand.themeColor,
    __BRAND_FAVICON__: brand.favicon,
  }
  return {
    name: "brand-html",
    transformIndexHtml(html) {
      return html.replace(/__BRAND_[A-Z_]+__/g, (token) => {
        if (!(token in tokens)) throw new Error(`[brand-html] Unknown token ${token} in index.html`)
        return escapeHtml(tokens[token])
      })
    },
  }
}

/**
 * Uploads source maps so Sentry shows real files and lines instead of minified
 * code. On only when all three variables are set (Vercel), so local and CI
 * builds don't need Sentry.
 */
const { SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT } = process.env
const uploadSourceMaps = Boolean(SENTRY_AUTH_TOKEN && SENTRY_ORG && SENTRY_PROJECT)

function sentrySourceMaps() {
  return sentryVitePlugin({
    authToken: SENTRY_AUTH_TOKEN,
    org: SENTRY_ORG,
    project: SENTRY_PROJECT,
    telemetry: false,
    // Maps contain our source code: never deploy them, even if the upload fails.
    sourcemaps: { delete: true },
    // A Sentry outage or expired token must not block a deploy.
    errorHandler: (error) => console.warn(`[sentry] Source map upload failed: ${error.message}`),
  })
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    brandHtml(loadEnv(mode, process.cwd(), "VITE_")),
    ...(uploadSourceMaps ? [sentrySourceMaps()] : []),
  ],
  // "hidden": no sourceMappingURL comment in the served files.
  build: { sourcemap: uploadSourceMaps ? "hidden" : false },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      // Proxy all /api requests to the FastAPI backend.
      // This makes the browser see both origins as the same (localhost:5173),
      // so the HttpOnly auth_token cookie is always included in requests.
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
}))
