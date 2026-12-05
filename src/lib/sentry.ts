/**
 * Error tracking (PRA-004). Enabled only when VITE_SENTRY_DSN is set at build
 * time, so local dev and tests stay silent.
 */
import * as Sentry from "@sentry/react";

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;

export function initSentry() {
    if (!dsn) return;
    Sentry.init({
        dsn,
        environment: import.meta.env.MODE,
        release: import.meta.env.VITE_RELEASE as string | undefined,
        tracesSampleRate: 0.1,
        sendDefaultPii: false,
    });
}

export function reportError(error: unknown, componentStack?: string | null) {
    if (!dsn) return;
    Sentry.captureException(error, componentStack ? { extra: { componentStack } } : undefined);
}
