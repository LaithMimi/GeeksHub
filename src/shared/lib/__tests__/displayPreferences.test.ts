import { describe, it, expect, beforeEach, vi } from "vitest";
import {
    DISPLAY_PREFS_EVENT,
    applyDisplayPreferences,
    applyStoredDisplayPreferences,
    getStoredDisplayPreferences,
    isReduceMotionEnabled,
} from "../displayPreferences";

beforeEach(() => {
    localStorage.clear();
    document.body.className = "";
});

describe("displayPreferences", () => {
    it("applies stored preferences at boot, before any settings page mounts", () => {
        localStorage.setItem("geekshub-reduce-motion", "true");
        localStorage.setItem("geekshub-compact-mode", "true");

        applyStoredDisplayPreferences();

        expect(document.body).toHaveClass("reduce-motion");
        expect(document.body).toHaveClass("compact");
        expect(isReduceMotionEnabled()).toBe(true);
    });

    it("defaults to off when nothing is stored", () => {
        applyStoredDisplayPreferences();
        expect(document.body).not.toHaveClass("reduce-motion");
        expect(getStoredDisplayPreferences()).toEqual({ reduceMotion: false, compactMode: false });
    });

    it("caches what it applies, so the next load starts from the user's choice", () => {
        applyDisplayPreferences({ reduceMotion: true, compactMode: false });
        expect(getStoredDisplayPreferences()).toEqual({ reduceMotion: true, compactMode: false });

        applyDisplayPreferences({ reduceMotion: false });
        expect(document.body).not.toHaveClass("reduce-motion");
        expect(localStorage.getItem("geekshub-reduce-motion")).toBe("false");
    });

    it("only touches the keys it is given", () => {
        applyDisplayPreferences({ compactMode: true, reduceMotion: true });
        applyDisplayPreferences({ compactMode: false });
        expect(document.body).toHaveClass("reduce-motion");
        expect(document.body).not.toHaveClass("compact");
    });

    it("notifies listeners such as useReducedMotion", () => {
        const listener = vi.fn();
        window.addEventListener(DISPLAY_PREFS_EVENT, listener);
        applyDisplayPreferences({ reduceMotion: true });
        window.removeEventListener(DISPLAY_PREFS_EVENT, listener);
        expect(listener).toHaveBeenCalledTimes(1);
    });
});
