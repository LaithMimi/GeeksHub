export interface RotatedLayout {
    /** Size the image occupies in the page after rotation (what scrolling sees). */
    boxWidth: number;
    boxHeight: number;
    /** Size of the unrotated <img>, and where to place it inside the box. */
    imageWidth: number;
    imageHeight: number;
    left: number;
    top: number;
}

/**
 * Lays out an image that is zoomed and rotated by a multiple of 90°.
 *
 * A CSS rotate() doesn't change an element's layout box, so a landscape image
 * turned 90° would spill above the scroll container, where it can't be reached.
 * Instead the box reserves the rotated bounds (width and height swap) and the
 * image is placed so its rotated shape fills that box exactly.
 *
 * @param fitWidth width the image has at 100% zoom, in px
 */
export function rotatedImageLayout(
    fitWidth: number,
    naturalWidth: number,
    naturalHeight: number,
    scale: number,
    rotation: number,
): RotatedLayout {
    const imageWidth = Math.max(0, fitWidth * scale);
    const imageHeight = naturalWidth > 0 ? imageWidth * (naturalHeight / naturalWidth) : 0;
    const quarterTurn = ((rotation % 180) + 180) % 180 === 90;
    const boxWidth = quarterTurn ? imageHeight : imageWidth;
    const boxHeight = quarterTurn ? imageWidth : imageHeight;
    return {
        boxWidth,
        boxHeight,
        imageWidth,
        imageHeight,
        // rotate() turns around the image's centre, so centring the unrotated
        // image on the box's centre lines its rotated shape up with the box.
        left: (boxWidth - imageWidth) / 2,
        top: (boxHeight - imageHeight) / 2,
    };
}
