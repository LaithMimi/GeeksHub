import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import i18n from "@/i18n";
import { applyDisplayPreferences } from "@/shared/lib/displayPreferences";
import { useSyncLanguageFromSettings } from "../useLanguage";

const getSettings = vi.fn();
vi.mock("@/features/settings/services/settingsService", () => ({
    getSettings: () => getSettings(),
}));

type ServerSettings = { language: string; reduceMotion: boolean; compactMode: boolean };

/** A getSettings() call the test resolves by hand, to simulate a slow response. */
function deferredSettings() {
    let resolve!: (s: ServerSettings) => void;
    const promise = new Promise<ServerSettings>((r) => { resolve = r; });
    getSettings.mockReturnValueOnce(promise);
    return { resolve: async (s: ServerSettings) => { resolve(s); await promise; await Promise.resolve(); } };
}

beforeEach(async () => {
    localStorage.clear();
    document.body.className = "";
    getSettings.mockReset();
    await i18n.changeLanguage("en");
});

afterEach(async () => {
    await i18n.changeLanguage("en");
});

describe("useSyncLanguageFromSettings", () => {
    it("adopts the server's language and display preferences", async () => {
        const request = deferredSettings();
        renderHook(() => useSyncLanguageFromSettings("user-1"));

        await request.resolve({ language: "he", reduceMotion: true, compactMode: true });

        await waitFor(() => expect(i18n.language).toBe("he"));
        expect(document.body).toHaveClass("reduce-motion");
        expect(document.body).toHaveClass("compact");
    });

    it("keeps a display preference changed while the request was in flight", async () => {
        const request = deferredSettings();
        renderHook(() => useSyncLanguageFromSettings("user-1"));

        // The user turns Reduce motion on in Settings before the slow response lands.
        applyDisplayPreferences({ reduceMotion: true, compactMode: false });
        await request.resolve({ language: "en", reduceMotion: false, compactMode: false });

        expect(document.body).toHaveClass("reduce-motion");
        expect(localStorage.getItem("geekshub-reduce-motion")).toBe("true");
    });

    it("keeps a language changed while the request was in flight", async () => {
        const request = deferredSettings();
        renderHook(() => useSyncLanguageFromSettings("user-1"));

        await i18n.changeLanguage("ar");
        await request.resolve({ language: "he", reduceMotion: false, compactMode: false });

        expect(i18n.language).toBe("ar");
    });

    it("ignores a slow response for an account that was switched away from", async () => {
        const first = deferredSettings();
        const second = deferredSettings();
        const { rerender } = renderHook(({ id }) => useSyncLanguageFromSettings(id), {
            initialProps: { id: "user-a" },
        });
        rerender({ id: "user-b" });

        // B's settings land first, then A's stale response arrives.
        await second.resolve({ language: "en", reduceMotion: false, compactMode: true });
        await first.resolve({ language: "he", reduceMotion: true, compactMode: false });

        expect(i18n.language).toBe("en");
        expect(document.body).not.toHaveClass("reduce-motion");
        expect(document.body).toHaveClass("compact");
    });

    it("syncs again when the same account signs back in after a dropped response", async () => {
        const first = deferredSettings();
        const second = deferredSettings();
        const { rerender } = renderHook(({ id }: { id: string | null }) => useSyncLanguageFromSettings(id), {
            initialProps: { id: "user-a" as string | null },
        });
        rerender({ id: null });
        await first.resolve({ language: "he", reduceMotion: true, compactMode: false });
        expect(i18n.language).toBe("en");

        rerender({ id: "user-a" });
        await second.resolve({ language: "he", reduceMotion: true, compactMode: false });

        await waitFor(() => expect(i18n.language).toBe("he"));
        expect(document.body).toHaveClass("reduce-motion");
        expect(getSettings).toHaveBeenCalledTimes(2);
    });

    it("applies the new account's settings when the old response lands first", async () => {
        const first = deferredSettings();
        const second = deferredSettings();
        const { rerender } = renderHook(({ id }) => useSyncLanguageFromSettings(id), {
            initialProps: { id: "user-a" },
        });
        rerender({ id: "user-b" });

        await first.resolve({ language: "he", reduceMotion: true, compactMode: false });
        await second.resolve({ language: "en", reduceMotion: false, compactMode: true });

        expect(i18n.language).toBe("en");
        expect(document.body).not.toHaveClass("reduce-motion");
        expect(document.body).toHaveClass("compact");
    });
});
