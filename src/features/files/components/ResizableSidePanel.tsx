import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { useResizablePanel } from "@/features/files/hooks/useResizablePanel";

/** Width of the collapsed strip (the panel's own open button). */
const COLLAPSED_WIDTH = 48;

/**
 * Frame for the file page's side panel (AI chat, notes, Q&A). Open, it is as
 * wide as the user last dragged it, never more than 60% of the page; closed,
 * it is a 48px strip. The drag handle sits on the panel's start edge.
 */
export function ResizableSidePanel({ open, children }: { open: boolean; children: ReactNode }) {
    const { t } = useTranslation();
    const { width, dragging, handleProps } = useResizablePanel();

    return (
        <div
            className={cn(
                "relative shrink-0 border-s border-border/20 bg-black/40 backdrop-blur-2xl",
                !dragging && "transition-[width] duration-300 ease-in-out",
            )}
            style={{ width: open ? width : COLLAPSED_WIDTH, maxWidth: "60%" }}
        >
            {open && (
                <div
                    {...handleProps}
                    aria-label={t("assistant.resize")}
                    title={t("assistant.resize")}
                    data-dragging={dragging || undefined}
                    className="group absolute inset-y-0 -start-1.5 z-30 flex w-3 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none"
                >
                    <span className="h-full w-px bg-transparent transition-colors duration-150 group-hover:bg-primary/50 group-focus-visible:bg-primary group-data-[dragging]:bg-primary" />
                    <span className="absolute h-8 w-1 rounded-full bg-foreground/25 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[dragging]:bg-primary group-data-[dragging]:opacity-100" />
                </div>
            )}
            {children}
        </div>
    );
}
