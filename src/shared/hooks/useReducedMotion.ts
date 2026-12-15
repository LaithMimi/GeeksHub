import { useCallback, useSyncExternalStore } from "react";
import { DISPLAY_PREFS_EVENT, isReduceMotionEnabled } from "@/shared/lib/displayPreferences";

const QUERY = "(prefers-reduced-motion: reduce)";

/** True when the OS asks for reduced motion or the user turned it on in Settings. */
export function useReducedMotion() {
    const subscribe = useCallback((onChange: () => void) => {
        const mql = window.matchMedia(QUERY);
        mql.addEventListener("change", onChange);
        window.addEventListener(DISPLAY_PREFS_EVENT, onChange);
        return () => {
            mql.removeEventListener("change", onChange);
            window.removeEventListener(DISPLAY_PREFS_EVENT, onChange);
        };
    }, []);
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(QUERY).matches || isReduceMotionEnabled(),
        () => false,
    );
}
