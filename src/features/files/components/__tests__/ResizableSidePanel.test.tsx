import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { ResizableSidePanel } from "../ResizableSidePanel";
import { PANEL_DEFAULT_WIDTH, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH } from "@/features/files/hooks/useResizablePanel";

const KEY = "geekshub.filePanelWidth";

function renderPanel(open = true) {
    return render(<ResizableSidePanel open={open}><p>panel body</p></ResizableSidePanel>);
}

const handle = () => screen.getByRole("separator", { name: /resize panel/i });
const frameWidth = () => (screen.getByText("panel body").parentElement as HTMLElement).style.width;

describe("ResizableSidePanel", () => {
    beforeEach(() => localStorage.clear());

    it("opens at the default width with an accessible handle", () => {
        renderPanel();
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH}px`);
        expect(handle()).toHaveAttribute("aria-valuenow", String(PANEL_DEFAULT_WIDTH));
        expect(handle()).toHaveAttribute("aria-valuemin", String(PANEL_MIN_WIDTH));
        expect(handle()).toHaveAttribute("aria-valuemax", String(PANEL_MAX_WIDTH));
    });

    it("collapses to a strip with no handle when closed", () => {
        renderPanel(false);
        expect(frameWidth()).toBe("48px");
        expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    });

    it("restores the saved width, clamped to the limits", () => {
        localStorage.setItem(KEY, "500");
        const { unmount } = renderPanel();
        expect(frameWidth()).toBe("500px");
        unmount();

        localStorage.setItem(KEY, "5000");
        renderPanel();
        expect(frameWidth()).toBe(`${PANEL_MAX_WIDTH}px`);
    });

    it("ignores a corrupt saved width", () => {
        localStorage.setItem(KEY, "wide");
        renderPanel();
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH}px`);
    });

    it("resizes with the keyboard (LTR: left grows) and saves", () => {
        renderPanel();
        fireEvent.keyDown(handle(), { key: "ArrowLeft" });
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH + 16}px`);
        fireEvent.keyDown(handle(), { key: "ArrowRight" });
        fireEvent.keyDown(handle(), { key: "ArrowRight" });
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH - 16}px`);
        expect(localStorage.getItem(KEY)).toBe(String(PANEL_DEFAULT_WIDTH - 16));
    });

    it("Home / End jump to the limits; Enter and double-click restore the default", () => {
        renderPanel();
        fireEvent.keyDown(handle(), { key: "End" });
        expect(frameWidth()).toBe(`${PANEL_MAX_WIDTH}px`);
        fireEvent.keyDown(handle(), { key: "Enter" });
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH}px`);
        fireEvent.keyDown(handle(), { key: "Home" });
        expect(frameWidth()).toBe(`${PANEL_MIN_WIDTH}px`);
        fireEvent.doubleClick(handle());
        expect(frameWidth()).toBe(`${PANEL_DEFAULT_WIDTH}px`);
    });

    it("never goes past the limits", () => {
        renderPanel();
        fireEvent.keyDown(handle(), { key: "Home" });
        fireEvent.keyDown(handle(), { key: "ArrowRight" });
        expect(frameWidth()).toBe(`${PANEL_MIN_WIDTH}px`);
    });

    it("resizes from the width on screen when the page caps the panel", () => {
        localStorage.setItem(KEY, String(PANEL_MAX_WIDTH));
        renderPanel();
        const frame = screen.getByText("panel body").parentElement as HTMLElement;
        // The page is narrow: 60% of it is 600px, so the 720px panel shows at 600px.
        vi.spyOn(frame, "getBoundingClientRect").mockReturnValue({ width: 600 } as DOMRect);

        fireEvent.keyDown(handle(), { key: "ArrowRight" }); // LTR: right shrinks
        expect(frameWidth()).toBe(`${600 - 16}px`);
    });
});
