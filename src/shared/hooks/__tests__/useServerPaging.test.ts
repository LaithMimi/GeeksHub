import { act, renderHook } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { useClampToLastPage, useFilterKeyedPage } from "../useServerPaging";

describe("useFilterKeyedPage", () => {
    it("reads as page 0 as soon as the filter key changes", () => {
        const { result, rerender } = renderHook(({ k }) => useFilterKeyedPage(k), { initialProps: { k: "a" } });
        act(() => result.current[1](3));
        expect(result.current[0]).toBe(3);

        rerender({ k: "b" });
        expect(result.current[0]).toBe(0);
    });

    it("does not reopen an old page when returning to an earlier key", () => {
        const { result, rerender } = renderHook(({ k }) => useFilterKeyedPage(k), { initialProps: { k: "a" } });
        act(() => result.current[1](2));

        rerender({ k: "b" });
        rerender({ k: "a" });

        expect(result.current[0]).toBe(0);
    });
});

describe("useClampToLastPage", () => {
    const empty = (page: number, total: number) => ({ data: [], total, page, limit: 10 });

    it("steps back to the new last page when the current one is empty", () => {
        const set = vi.fn();
        renderHook(() => useClampToLastPage(empty(4, 15), false, 3, 10, set));
        expect(set).toHaveBeenCalledWith(1);
    });

    it("ignores placeholder data and responses for another page", () => {
        const set = vi.fn();
        renderHook(() => useClampToLastPage(empty(4, 15), true, 3, 10, set));
        renderHook(() => useClampToLastPage(empty(2, 15), false, 3, 10, set));
        expect(set).not.toHaveBeenCalled();
    });

    it("leaves page 0 alone even when empty", () => {
        const set = vi.fn();
        renderHook(() => useClampToLastPage(empty(1, 0), false, 0, 10, set));
        expect(set).not.toHaveBeenCalled();
    });
});
