import { useLayoutEffect, useRef, useState } from "react";
import { rotatedImageLayout } from "./rotatedLayout";

interface RotatableImageProps {
    src: string;
    alt: string;
    /** Zoom factor; 1 = `fitFraction` of the available width. */
    scale: number;
    /** Degrees, a multiple of 90. */
    rotation: number;
    /** Share of the available width the image fills at 100% zoom. */
    fitFraction?: number;
    onError?: () => void;
    className?: string;
}

/**
 * An image with zoom and quarter-turn rotation that always stays fully
 * scrollable: its box reserves the rotated, zoomed bounds, and it is a block
 * with auto margins (not a shrinkable flex item), so zooming past the
 * container's width grows it instead of being squeezed back, and overflow
 * starts at the left edge instead of being centred out of reach.
 *
 * Place it inside an `overflow-auto` container.
 */
export function RotatableImage({ src, alt, scale, rotation, fitFraction = 1, onError, className }: RotatableImageProps) {
    const measureRef = useRef<HTMLDivElement>(null);
    const [availableWidth, setAvailableWidth] = useState(0);
    // Keyed by src so a new file never uses the previous one's size.
    const [loaded, setLoaded] = useState<{ src: string; width: number; height: number } | null>(null);
    const natural = loaded?.src === src ? loaded : null;

    useLayoutEffect(() => {
        const el = measureRef.current;
        if (!el) return;
        const measure = () => setAvailableWidth(el.clientWidth);
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const layout = natural && availableWidth > 0
        ? rotatedImageLayout(availableWidth * fitFraction, natural.width, natural.height, scale, rotation)
        : null;

    return (
        // Full-width block: measures the space available, and doesn't grow with the image.
        <div ref={measureRef} className="w-full min-w-0 self-stretch">
            <div
                className="relative mx-auto"
                style={layout ? { width: layout.boxWidth, height: layout.boxHeight } : undefined}
            >
                <img
                    src={src}
                    alt={alt}
                    onError={onError}
                    onLoad={(e) => setLoaded({ src, width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                    style={layout ? {
                        position: "absolute",
                        left: layout.left,
                        top: layout.top,
                        width: layout.imageWidth,
                        height: layout.imageHeight,
                        maxWidth: "none",
                        transform: `rotate(${rotation}deg)`,
                    } : { width: `${fitFraction * 100}%`, visibility: "hidden" }}
                    className={className}
                />
            </div>
        </div>
    );
}
