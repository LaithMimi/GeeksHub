import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Settings from "../Settings";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const service = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn() }));
vi.mock("../../services/settingsService", () => service);

// Isolate the page from catalog queries, theme/language plumbing and the
// privacy section, none of which this test is about.
vi.mock("@/features/courses/hooks/useCatalog", () => ({
    useMajors: () => ({ data: [] }),
    useYears: () => ({ data: [] }),
}));
vi.mock("@/shared/hooks/useTheme", () => ({ useTheme: () => ({ theme: "dark", setTheme: vi.fn() }) }));
vi.mock("@/shared/hooks/useLanguage", () => ({
    useLanguage: () => ({ language: "en", setLanguage: vi.fn(), languages: [] }),
}));
vi.mock("../../components/PrivacySection", () => ({ PrivacySection: () => null }));

const stored = {
    language: "en", defaultMajorId: null, defaultYearId: null,
    notifyNewMaterials: false, notifyAdminUpdates: false, notifyComments: false,
    reduceMotion: false, compactMode: false,
};

describe("Settings save errors", () => {
    beforeEach(() => {
        toast.error.mockReset();
        service.getSettings.mockReset().mockResolvedValue(stored);
        service.updateSettings.mockReset();
    });

    async function toggleFirstSwitch() {
        render(<Settings />);
        await waitFor(() => expect(service.getSettings).toHaveBeenCalled());
        const [first] = await screen.findAllByRole("switch");
        await userEvent.click(first);
    }

    it("tells the user when a save fails", async () => {
        service.updateSettings.mockRejectedValue(new Error("offline"));
        await toggleFirstSwitch();

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
            "Couldn't save your settings. Check your connection and try again.",
            { id: "settings-save-failed" },
        ), { timeout: 2000 });
    });

    it("stays quiet when the save succeeds", async () => {
        service.updateSettings.mockResolvedValue(stored);
        await toggleFirstSwitch();

        await waitFor(() => expect(service.updateSettings).toHaveBeenCalled(), { timeout: 2000 });
        expect(toast.error).not.toHaveBeenCalled();
    });
});
