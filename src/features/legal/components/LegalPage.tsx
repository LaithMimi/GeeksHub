import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { brand, useBrandVars } from "@/config/brand";

/** Bump when the text of either document changes meaningfully. */
const LEGAL_LAST_UPDATED = "2026-12-13";

interface LegalPageProps {
    /** i18n namespace under `legal`, e.g. "privacy" → legal.privacy.* */
    doc: "privacy" | "terms";
    /** Section ids in display order; each has `title` and `body` keys. */
    sections: readonly string[];
}

/**
 * Public (signed-out) document page for the privacy policy and terms.
 * Section bodies may hold several paragraphs separated by a blank line.
 */
export default function LegalPage({ doc, sections }: LegalPageProps) {
    const { t, i18n } = useTranslation();
    const vars = useBrandVars();
    const title = t(`legal.${doc}.title`, vars);

    useEffect(() => {
        const previous = document.title;
        document.title = `${title} · ${brand.name}`;
        return () => { document.title = previous; };
    }, [title]);

    // index.html is shared by every route, so it carries no canonical; each
    // public document declares its own while it is mounted.
    useEffect(() => {
        const link = document.createElement("link");
        link.rel = "canonical";
        link.href = `${brand.siteUrl}/${doc}`;
        document.head.appendChild(link);
        return () => link.remove();
    }, [doc]);

    const updated = new Intl.DateTimeFormat(i18n.language, { dateStyle: "long" })
        .format(new Date(`${LEGAL_LAST_UPDATED}T00:00:00`));

    return (
        <div className="min-h-screen bg-background text-foreground">
            <main className="mx-auto max-w-2xl px-6 py-12 sm:py-16">
                <Link
                    to="/auth"
                    className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
                    {t("legal.back", vars)}
                </Link>

                <h1 className="mt-8 text-4xl font-display font-bold tracking-tight">{title}</h1>
                <p className="mt-2 text-sm text-muted-foreground">{t("legal.updated", { date: updated })}</p>
                <p className="mt-6 max-w-prose text-base leading-relaxed text-foreground/80">{t(`legal.${doc}.intro`, vars)}</p>

                {sections.map((id) => (
                    <section key={id} aria-labelledby={`legal-${id}`} className="mt-10">
                        <h2 id={`legal-${id}`} className="text-xl font-semibold">
                            {t(`legal.${doc}.sections.${id}.title`, vars)}
                        </h2>
                        {t(`legal.${doc}.sections.${id}.body`, vars).split("\n\n").map((para, i) => (
                            <p key={i} className="mt-3 max-w-prose text-base leading-relaxed text-foreground/80">{para}</p>
                        ))}
                        {id === "contact" && brand.contactEmail && (
                            <p className="mt-3 max-w-prose text-base leading-relaxed text-foreground/80">
                                {t("legal.contactEmail", { email: brand.contactEmail })}
                            </p>
                        )}
                    </section>
                ))}

                <nav className="mt-16 flex gap-6 border-t border-border pt-6 text-sm text-muted-foreground">
                    <Link to="/privacy" className="hover:text-foreground transition-colors">{t("legal.privacyLink")}</Link>
                    <Link to="/terms" className="hover:text-foreground transition-colors">{t("legal.termsLink")}</Link>
                </nav>
            </main>
        </div>
    );
}
