import { useCallback, useEffect, useState } from "react";
import type { Paginated } from "@/types/domain";

/**
 * The page index of a server-paged list, tied to the filters it belongs to.
 *
 * Pass a string that changes whenever the filters do (tab, search, order...).
 * A new key reads as page 0 in the same render: no effect-based reset, so no
 * request for the old page under the new filters and no late update can
 * override it. The reset is also stored (React's adjust-state-during-render
 * pattern), otherwise returning to an earlier filter would match its old key
 * and reopen its old page.
 */
export function useFilterKeyedPage(filterKey: string): [number, (index: number) => void] {
    const [state, setState] = useState({ key: filterKey, index: 0 });
    if (state.key !== filterKey) {
        setState({ key: filterKey, index: 0 });
    }
    const pageIndex = state.key === filterKey ? state.index : 0;
    const setPageIndex = useCallback(
        (index: number) => setState({ key: filterKey, index }),
        [filterKey],
    );
    return [pageIndex, setPageIndex];
}

/**
 * Steps back to the new last page when the current one comes back empty
 * (its last rows were acted on, or the list shrank meanwhile) instead of
 * showing "no results".
 *
 * Only a real response for the page actually requested counts: a placeholder
 * (the previous query's rows while the new one loads) or a late response for
 * another page must not move the user.
 */
export function useClampToLastPage(
    page: Paginated<unknown> | undefined,
    isPlaceholderData: boolean,
    pageIndex: number,
    pageSize: number,
    setPageIndex: (index: number) => void,
): void {
    useEffect(() => {
        if (!page || isPlaceholderData || page.page !== pageIndex + 1) return;
        if (page.data.length === 0 && pageIndex > 0) {
            setPageIndex(Math.max(0, Math.ceil(page.total / pageSize) - 1));
        }
    }, [page, isPlaceholderData, pageIndex, pageSize, setPageIndex]);
}
