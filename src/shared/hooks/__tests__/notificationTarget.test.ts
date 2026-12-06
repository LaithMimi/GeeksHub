import { describe, expect, it } from "vitest";
import { notificationTarget } from "../useInAppNotifications";

describe("notificationTarget", () => {
    it("returns in-app paths unchanged", () => {
        expect(notificationTarget("/courses/c1/files/f1")).toBe("/courses/c1/files/f1");
        expect(notificationTarget("/uploads")).toBe("/uploads");
    });

    it("returns null when there is no link", () => {
        expect(notificationTarget(null)).toBeNull();
        expect(notificationTarget(undefined)).toBeNull();
        expect(notificationTarget("")).toBeNull();
    });

    it("rejects anything that could leave the app", () => {
        expect(notificationTarget("https://evil.example")).toBeNull();
        expect(notificationTarget("//evil.example")).toBeNull();
        expect(notificationTarget("/\\evil.example")).toBeNull();
        expect(notificationTarget("javascript:alert(1)")).toBeNull();
        expect(notificationTarget("courses/c1")).toBeNull();
    });
});
