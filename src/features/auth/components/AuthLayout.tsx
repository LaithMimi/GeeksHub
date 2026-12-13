import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

interface AuthLayoutProps {
    children: ReactNode;
    bgGradientPosition?: string;
}

export default function AuthLayout({ children }: AuthLayoutProps) {
    const { t } = useTranslation();
    return (
        <div className="min-h-screen w-full overflow-hidden font-sans text-foreground">
            {children}
            <footer className="fixed inset-x-0 bottom-0 z-[110] flex justify-center gap-5 py-3 text-xs font-medium text-foreground/70 pointer-events-none">
                <Link to="/privacy" className="pointer-events-auto hover:text-foreground hover:underline underline-offset-2">{t("legal.privacyLink")}</Link>
                <Link to="/terms" className="pointer-events-auto hover:text-foreground hover:underline underline-offset-2">{t("legal.termsLink")}</Link>
            </footer>
        </div>
    );
}
