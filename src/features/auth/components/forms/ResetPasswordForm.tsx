import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authService, type AuthError } from "@/features/auth/api/authService";
import { Loader2, CheckCircle2, Lock, Eye, EyeOff } from "lucide-react";
import { Link } from "react-router-dom";
import { FieldError, FormErrorSummary } from "@/shared/components/errors";

/**
 * Prefer the token from the URL fragment (#token=...) over the query string.
 * Fragments are never sent to servers, never logged, and never leak via the
 * Referer header — unlike query params. Query is kept as a fallback so existing
 * email links keep working until the backend switches to fragment-based links.
 */
function readResetToken(searchParams: URLSearchParams): string {
    const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
    const fromHash = new URLSearchParams(hash).get("token");
    return fromHash || searchParams.get("token") || "";
}

export default function ResetPasswordForm() {
    const { t } = useTranslation();
    const [searchParams] = useSearchParams();
    const token = readResetToken(searchParams);

    const [isLoading, setIsLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirmPassword?: string }>({});
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setFieldErrors({});

        const form = e.target as HTMLFormElement;
        const formData = new FormData(form);
        const password = formData.get("password") as string;
        const confirmPassword = formData.get("confirmPassword") as string;

        const errors: { password?: string; confirmPassword?: string } = {};
        if (password.length < 8) {
            errors.password = t("auth.signUp.errors.passwordLength");
        }
        if (password !== confirmPassword) {
            errors.confirmPassword = t("auth.signUp.errors.passwordMatch");
        }
        if (Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            const firstInvalid = errors.password ? "password" : "confirmPassword";
            form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
            return;
        }

        setIsLoading(true);
        try {
            await authService.confirmPasswordReset({ token, password });
            setSuccess(true);
        } catch (err) {
            const authErr = err as AuthError;
            setError(authErr?.message || t("auth.reset.failed"));
        } finally {
            setIsLoading(false);
        }
    };

    if (success) {
        return (
            <div className="flex flex-col items-center justify-center space-y-4 py-8 text-center animate-in fade-in zoom-in-95 duration-300">
                <div className="rounded-full bg-green-100 p-3 text-green-600 dark:bg-green-900/20 auth-success-pulse">
                    <CheckCircle2 className="h-8 w-8" />
                </div>
                <div className="space-y-2">
                    <h3 className="text-2xl font-semibold">{t("auth.reset.doneTitle")}</h3>
                    <p className="text-muted-foreground text-sm max-w-[280px]">
                        {t("auth.reset.doneBody")}
                    </p>
                </div>
                <Button className="w-full mt-4" asChild>
                    <Link to="/auth">{t("auth.signIn.tab")}</Link>
                </Button>
            </div>
        );
    }

    if (!token) {
        return (
            <div className="text-center p-8 space-y-4">
                <div className="p-3 bg-red-100 rounded-full w-fit mx-auto text-red-600">
                    <Lock className="h-6 w-6" />
                </div>
                <h3 className="text-2xl font-semibold">{t("auth.reset.expiredTitle")}</h3>
                <p className="text-muted-foreground text-base">
                    {t("auth.reset.expiredBody")}
                </p>
                <Button variant="outline" asChild>
                    <Link to="/auth">{t("auth.forgot.back")}</Link>
                </Button>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 animate-in fade-in duration-300 w-full max-w-sm mx-auto p-6 bg-card rounded-xl shadow-lg border">
            <div className="text-center mb-2">
                <h2 className="text-3xl font-bold">{t("auth.reset.title")}</h2>
                <p className="text-base text-muted-foreground">{t("auth.reset.subtitle")}</p>
            </div>

            <div className="space-y-4">
                <div className="space-y-2">
                    <Label htmlFor="password">{t("auth.reset.newPassword")}</Label>
                    <div className="relative">
                        <Input
                            id="password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            placeholder={t("auth.fields.passwordNewPlaceholder")}
                            className="h-11 pe-10"
                            required
                            autoFocus
                            disabled={isLoading}
                            aria-invalid={!!fieldErrors.password || undefined}
                            aria-describedby={fieldErrors.password ? "reset-password-error" : undefined}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            disabled={isLoading}
                            aria-label={showPassword ? t("auth.fields.hidePassword") : t("auth.fields.showPassword")}
                        >
                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                    </div>
                    <FieldError id="reset-password-error">{fieldErrors.password}</FieldError>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="confirmPassword">{t("auth.fields.confirmPassword")}</Label>
                    <div className="relative">
                        <Input
                            id="confirmPassword"
                            name="confirmPassword"
                            type={showConfirmPassword ? "text" : "password"}
                            placeholder={t("auth.fields.confirmPasswordPlaceholder")}
                            className="h-11 pe-10"
                            required
                            disabled={isLoading}
                            aria-invalid={!!fieldErrors.confirmPassword || undefined}
                            aria-describedby={fieldErrors.confirmPassword ? "reset-confirm-error" : undefined}
                        />
                        <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            disabled={isLoading}
                            aria-label={showConfirmPassword ? t("auth.fields.hidePassword") : t("auth.fields.showPassword")}
                        >
                            {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                    </div>
                    <FieldError id="reset-confirm-error">{fieldErrors.confirmPassword}</FieldError>
                </div>
            </div>

            <FormErrorSummary message={error} autoFocus />

            <Button className="w-full mt-2" type="submit" disabled={isLoading}>
                {isLoading && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t("auth.reset.submit")}
            </Button>

            <Button variant="link" asChild className="text-xs text-muted-foreground">
                <Link to="/auth">{t("auth.forgot.back")}</Link>
            </Button>
        </form>
    );
}
