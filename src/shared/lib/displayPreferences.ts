/**
 * In-app display preferences (Settings → Reduce motion / Compact mode).
 *
 * The server owns the stored value; localStorage caches it so the choice
 * applies from the first paint on every page, not only while Settings is open.
 */

export interface DisplayPreferences {
    reduceMotion: boolean;
    compactMode: boolean;
}

export const DISPLAY_PREFS_EVENT = "geekshub:display-preferences";

const STORAGE_KEYS: Record<keyof DisplayPreferences, string> = {
    reduceMotion: "geekshub-reduce-motion",
    compactMode: "geekshub-compact-mode",
};

const BODY_CLASSES: Record<keyof DisplayPreferences, string> = {
    reduceMotion: "reduce-motion",
    compactMode: "compact",
};

function readStored(key: keyof DisplayPreferences): boolean {
    try {
        return localStorage.getItem(STORAGE_KEYS[key]) === "true";
    } catch {
        return false;
    }
}

export function getStoredDisplayPreferences(): DisplayPreferences {
    return { reduceMotion: readStored("reduceMotion"), compactMode: readStored("compactMode") };
}

// Bumped on every apply, so an async loader can tell whether the preferences
// changed (e.g. the user flipped a switch) while its request was in flight.
let revision = 0;

export function displayPreferencesRevision(): number {
    return revision;
}

/** Applies the given preferences to <body>, caches them, and notifies listeners. */
export function applyDisplayPreferences(prefs: Partial<DisplayPreferences>): void {
    revision += 1;
    for (const key of Object.keys(prefs) as (keyof DisplayPreferences)[]) {
        const value = prefs[key];
        if (typeof value !== "boolean") continue;
        document.body.classList.toggle(BODY_CLASSES[key], value);
        try {
            localStorage.setItem(STORAGE_KEYS[key], String(value));
        } catch { /* storage unavailable: the class still applies for this session */ }
    }
    window.dispatchEvent(new Event(DISPLAY_PREFS_EVENT));
}

/** Boot-time apply from the local cache, before the first render. */
export function applyStoredDisplayPreferences(): void {
    applyDisplayPreferences(getStoredDisplayPreferences());
}

export function isReduceMotionEnabled(): boolean {
    return document.body.classList.contains(BODY_CLASSES.reduceMotion);
}
