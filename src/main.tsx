/**
 * ============================================================================
 * APPLICATION ENTRY POINT
 * ============================================================================
 *
 * Bootstraps the React application with:
 * - ErrorBoundary for graceful crash handling
 * - AuthProvider for user authentication context
 * - ThemeProvider for dark/light mode
 * - React Router for navigation
 * - TanStack Query for data fetching
 * - Sonner for toast notifications
 * ============================================================================
 */

import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'
import { RouterProvider } from 'react-router-dom'
import { router } from './app/router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from "@/components/ui/sonner"
import { ThemeProvider } from "@/shared/hooks/useTheme"
import { AuthProvider, useAuth } from "@/features/auth/context/AuthContext"
import { useSyncLanguageFromSettings } from "@/shared/hooks/useLanguage"
import ErrorBoundary from "@/shared/components/ErrorBoundary"
import { ApiError } from "@/lib/apiClient"
import { MouseGlow } from "@/shared/components/MouseGlow"
import { Analytics } from '@vercel/analytics/react'
import { initSentry } from "@/lib/sentry"
import { applyStoredDisplayPreferences } from "@/shared/lib/displayPreferences"

initSentry()
// Reduce motion / compact mode must hold from the first paint, on every page.
applyStoredDisplayPreferences()

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: (failureCount, error) => {
                // Don't retry on 4xx errors (404 = not found, 401 = unauth, 403 = forbidden)
                if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
                    return false;
                }
                return failureCount < 2; // Retry server errors up to 2 times
            },
            refetchOnWindowFocus: false,
        },
    },
})

/** Adopts the signed-in user's saved language once per session. */
function LanguageSync() {
    const { user, isLoading } = useAuth()
    useSyncLanguageFromSettings(isLoading ? null : user?.id)
    return null
}

createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <LanguageSync />
            <div className="mesh-background" />
            <MouseGlow />
            <RouterProvider router={router} />
            <Toaster />
            <Analytics />
          </QueryClientProvider>
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>,
)
