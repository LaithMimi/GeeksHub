import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export const PANEL_MIN_WIDTH = 300;
export const PANEL_MAX_WIDTH = 720;
export const PANEL_DEFAULT_WIDTH = 360;
const KEY_STEP = 16;
const STORAGE_KEY = "geekshub.filePanelWidth";

const clamp = (w: number) => Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, Math.round(w)));

function readStored(): number {
    try {
        const raw = Number(localStorage.getItem(STORAGE_KEY));
        return Number.isFinite(raw) && raw > 0 ? clamp(raw) : PANEL_DEFAULT_WIDTH;
    } catch {
        return PANEL_DEFAULT_WIDTH;
    }
}

function store(width: number) {
    try {
        localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
        // Private mode / storage full: the width just won't be remembered.
    }
}

/**
 * The width the panel actually renders at. It can be less than the stored
 * width when the page is narrow (the frame caps itself at 60% of the page),
 * and dragging must start from what the user sees, not from the stored value.
 */
function renderedWidth(handle: HTMLElement, stored: number): number {
    const shown = handle.parentElement?.getBoundingClientRect().width;
    return shown ? Math.min(stored, Math.round(shown)) : stored;
}

/** The panel sits at the inline end, so growing it means moving the handle toward the start. */
const growSign = (el: Element) => (getComputedStyle(el).direction === "rtl" ? 1 : -1);

/**
 * Width of the file page's side panel, resized by dragging (or the arrow keys
 * on) a separator at the panel's start edge. Works in LTR and RTL, clamps to
 * [PANEL_MIN_WIDTH, PANEL_MAX_WIDTH], and remembers the width per browser.
 * Double-click (or Enter) on the handle restores the default.
 */
export function useResizablePanel() {
    const [width, setWidth] = useState(readStored);
    const [dragging, setDragging] = useState(false);
    const drag = useRef<{ startX: number; startWidth: number; sign: number; last: number } | null>(null);

    const commit = useCallback((w: number) => {
        const next = clamp(w);
        setWidth(next);
        store(next);
    }, []);

    const onPointerDown = (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const start = clamp(renderedWidth(e.currentTarget, width));
        drag.current = { startX: e.clientX, startWidth: start, sign: growSign(e.currentTarget), last: start };
        setDragging(true);
    };

    const onPointerMove = (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d) return;
        d.last = clamp(d.startWidth + (e.clientX - d.startX) * d.sign);
        setWidth(d.last);
    };

    const endDrag = (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d) return;
        drag.current = null;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
        store(d.last);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
        const sign = growSign(e.currentTarget);
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const toward = e.key === "ArrowLeft" ? -1 : 1;
            commit(renderedWidth(e.currentTarget, width) + toward * sign * KEY_STEP);
        } else if (e.key === "Home") {
            e.preventDefault();
            commit(PANEL_MIN_WIDTH);
        } else if (e.key === "End") {
            e.preventDefault();
            commit(PANEL_MAX_WIDTH);
        } else if (e.key === "Enter") {
            e.preventDefault();
            commit(PANEL_DEFAULT_WIDTH);
        }
    };

    const handleProps = {
        role: "separator" as const,
        tabIndex: 0,
        "aria-orientation": "vertical" as const,
        "aria-valuenow": width,
        "aria-valuemin": PANEL_MIN_WIDTH,
        "aria-valuemax": PANEL_MAX_WIDTH,
        onPointerDown,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onKeyDown,
        onDoubleClick: () => commit(PANEL_DEFAULT_WIDTH),
    };

    return { width, dragging, handleProps };
}
