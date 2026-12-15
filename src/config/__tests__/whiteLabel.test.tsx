/**
 * White-label override: a build with VITE_BRAND_NAME=Foo,
 * VITE_BRAND_INSTITUTION="Foo U" and VITE_BRAND_EMAIL_DOMAIN=foo.edu must not
 * show GeeksHub, Azrieli or JCE anywhere. The test setup already loaded the
 * app modules with the default brand, so they are re-imported after the env
 * is stubbed.
 */
import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import en from "@/i18n/locales/en.json";

let i18n: typeof import("@/i18n").default;
let brand: typeof import("@/config/brand").brand;
let BrandLogo: typeof import("@/shared/components/BrandLogo").default;
let SignUpForm: typeof import("@/features/auth/components/forms/SignUpForm").default;

beforeAll(async () => {
    vi.stubEnv("VITE_BRAND_NAME", "Foo");
    vi.stubEnv("VITE_BRAND_INSTITUTION", "Foo U");
    vi.stubEnv("VITE_BRAND_EMAIL_DOMAIN", "foo.edu");
    vi.stubEnv("VITE_BRAND_LOGO", "/foo-logo.png");
    vi.resetModules();
    i18n = (await import("@/i18n")).default;
    brand = (await import("@/config/brand")).brand;
    BrandLogo = (await import("@/shared/components/BrandLogo")).default;
    SignUpForm = (await import("@/features/auth/components/forms/SignUpForm")).default;
});

vi.mock("@/features/auth/context/AuthContext", () => ({ useAuth: () => ({ signUp: vi.fn() }) }));
vi.mock("@/features/courses/hooks/useCatalog", () => ({
    useMajors: () => ({ data: [], isLoading: false, isError: false }),
}));

const DEFAULT_BRAND = /GeeksHub|Azrieli|JCE|jce\.ac\.il|עזריאלי|عزرئيلي|عزرائيلي/;

type Tree = { [k: string]: string | Tree };
function keysOf(tree: Tree, prefix = ""): string[] {
    return Object.entries(tree).flatMap(([k, v]) =>
        typeof v === "string" ? [prefix + k] : keysOf(v, `${prefix}${k}.`));
}

afterAll(async () => {
    vi.unstubAllEnvs();
    await i18n.changeLanguage("en");
});

describe("white-label overrides", () => {
    it("resolves the brand from VITE_* env vars", () => {
        expect(brand.name).toBe("Foo");
        expect(brand.emailDomain).toBe("foo.edu");
        expect(brand.logo).toBe("/foo-logo.png");
        expect(brand.logoDark).toBe("/foo-logo.png"); // custom logo used in dark mode too
    });

    it.each(["en", "he", "ar"])("no translated string names the default brand (%s)", async (lng) => {
        await i18n.changeLanguage(lng);
        const leaks = keysOf(en as Tree)
            .map((key) => [key, i18n.t(key, { count: 2, email: "x", name: "x" })] as const)
            .filter(([, text]) => DEFAULT_BRAND.test(text));
        expect(leaks).toEqual([]);
    });

    it("fills {{brand}}, {{institution}} and {{domain}} without call-site vars", async () => {
        await i18n.changeLanguage("en");
        expect(i18n.t("auth.signUp.errors.email")).toBe("Use your Foo U email — it ends in @foo.edu.");
        expect(i18n.t("assistant.botName")).toBe("Foo AI");
        // A custom institution without a Hebrew name falls back to the English one.
        await i18n.changeLanguage("he");
        expect(i18n.t("auth.signUp.subtitle")).toContain("Foo U");
        await i18n.changeLanguage("en");
    });

    it("uses the brand logo and name", () => {
        render(<BrandLogo />);
        const imgs = screen.getAllByRole("img", { hidden: true });
        expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["/foo-logo.png", "/foo-logo.png"]);
        expect(imgs[0]).toHaveAttribute("alt", "Foo");
    });

    it("validates sign-up against the configured domain", async () => {
        const { container } = render(<MemoryRouter><SignUpForm /></MemoryRouter>);
        expect(container.textContent).not.toMatch(DEFAULT_BRAND);
        const email = screen.getByLabelText(/email/i) as HTMLInputElement;
        expect(email.placeholder).toBe("you@foo.edu");

        fireEvent.change(email, { target: { value: "me@post.jce.ac.il" } });
        fireEvent.submit(email.form!);
        expect(await screen.findByText("Use your Foo U email — it ends in @foo.edu.")).toBeInTheDocument();
    });
});
