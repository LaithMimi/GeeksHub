import { describe, it, expect } from "vitest";
import { rotatedImageLayout } from "../rotatedLayout";

describe("rotatedImageLayout", () => {
    it("keeps the image's own box when not rotated", () => {
        expect(rotatedImageLayout(600, 1200, 600, 1, 0)).toEqual({
            boxWidth: 600, boxHeight: 300, imageWidth: 600, imageHeight: 300, left: 0, top: 0,
        });
    });

    it("swaps the box for a quarter turn and centres the image in it", () => {
        // A 600x300 landscape image turned 90°: the box becomes 300x600 and the
        // unrotated image sits 150px down (not 150px above the top, out of reach).
        const layout = rotatedImageLayout(600, 1200, 600, 1, 90);
        expect(layout).toEqual({
            boxWidth: 300, boxHeight: 600, imageWidth: 600, imageHeight: 300, left: -150, top: 150,
        });
        // Rotated about its centre, the image spans exactly the box.
        const centreX = layout.left + layout.imageWidth / 2;
        const centreY = layout.top + layout.imageHeight / 2;
        expect(centreX - layout.imageHeight / 2).toBe(0);
        expect(centreY - layout.imageWidth / 2).toBe(0);
    });

    it("treats 270° like 90° and 180° like 0°", () => {
        expect(rotatedImageLayout(600, 1200, 600, 1, 270).boxHeight).toBe(600);
        expect(rotatedImageLayout(600, 1200, 600, 1, 180).boxHeight).toBe(300);
    });

    it("scales past the fit width instead of capping at it", () => {
        const layout = rotatedImageLayout(400, 500, 250, 2.5, 0);
        expect(layout.boxWidth).toBe(1000);
        expect(layout.boxHeight).toBe(500);
    });

    it("is empty until the image's size is known", () => {
        expect(rotatedImageLayout(400, 0, 0, 1, 0).boxHeight).toBe(0);
    });
});
