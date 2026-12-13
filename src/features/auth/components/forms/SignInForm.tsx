import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/context/AuthContext";
import { useNavigate } from "react-router-dom";
import { Loader2, Eye, EyeOff, ArrowRight, MailCheck } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorSummary } from "@/shared/components/errors";
import type { AuthError } from "@/features/auth/api/authService";
import { useResendVerification } from "@/features/auth/hooks/useResendVerification";
import { brand } from "@/config/brand";

interface SignInFormProps {
    onForgotPassword?: () => void;
}

export default function SignInForm({ onForgotPassword }: SignInFormProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const { t } = useTranslation();
    const { signIn } = useAuth();
    const navigate = useNavigate();

    // The email as typed at submit time, set only for the "email not verified"
    // failure (never for wrong-password), cleared as soon as the email is edited.
    const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
    const { resend, isSending: isResending, cooldown } = useResendVerification(unverifiedEmail);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError("");
        setFieldErrors({});
        setUnverifiedEmail(null);

        const formData = new FormData(e.target as HTMLFormElement);
        const email = formData.get("email") as string;
        const password = formData.get("password") as string;

        try {
            await signIn(email, password, rememberMe);
            navigate("/");
        } catch (err) {
            const authErr = err as AuthError;
            if (authErr?.code === "email_not_verified") {
                setUnverifiedEmail(email.trim().toLowerCase());
                setError(t("auth.resend.notVerified"));
            } else {
                setError(authErr?.message || t("auth.signIn.failed"));
            }
            setFieldErrors(authErr?.fieldErrors ?? {});
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="flex flex-col items-stretch w-full auth-focus-glow rounded-xl" noValidate>

            <div className="w-full space-y-3">
                <div>
                    <label htmlFor="signin-email" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.email")}</label>
                    <Input
                        id="signin-email"
                        name="email"
                        type="email"
                        dir="ltr"
                        placeholder={`you@${brand.emailDomain}`}
                        className="h-11"
                        required
                        autoFocus
                        disabled={isLoading}
                        aria-invalid={!!fieldErrors.email || undefined}
                        onChange={() => { if (unverifiedEmail) setUnverifiedEmail(null); }}
                    />
                </div>
                <div>
                    <label htmlFor="signin-password" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.password")}</label>
                    <div className="relative">
                        <Input
                            id="signin-password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            placeholder={t("auth.fields.passwordPlaceholder")}
                            className="h-11 pe-10"
                            required
                            disabled={isLoading}
                            aria-invalid={!!fieldErrors.password || undefined}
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
                </div>
            </div>

            <div className="w-full flex items-center justify-between mt-4 text-sm">
                <div className="flex items-center gap-2">
                    <Checkbox id="rememberMe" name="rememberMe" checked={rememberMe} onCheckedChange={(val) => setRememberMe(val === true)} disabled={isLoading} />
                    <label htmlFor="rememberMe" className="text-muted-foreground cursor-pointer select-none">{t("auth.signIn.rememberMe")}</label>
                </div>
                {/* Forgot Password Link */}
                <button
                    type="button"
                    onClick={onForgotPassword}
                    className="text-muted-foreground hover:text-foreground hover:underline bg-transparent border-none cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={isLoading}
                >
                    {t("auth.signIn.forgot")}
                </button>
            </div>

            <FormErrorSummary message={error} autoFocus className="w-full mt-4" />

            {unverifiedEmail && (
                <Button
                    type="button"
                    variant="outline"
                    className="w-full mt-3 rounded-full"
                    onClick={() => void resend()}
                    disabled={isResending || cooldown > 0}
                    aria-busy={isResending || undefined}
                >
                    {isResending
                        ? <Loader2 className="me-2 h-4 w-4 animate-spin" />
                        : <MailCheck className="me-2 h-4 w-4" />}
                    {cooldown > 0 ? t("auth.resend.cooldown", { seconds: cooldown }) : t("auth.resend.button")}
                </Button>
            )}

            {/* Submit Button */}
            <Button
                className="rounded-full w-full px-12 py-6 mt-6 font-semibold uppercase text-sm tracking-wider transition-all active:scale-95 group"
                type="submit"
                disabled={isLoading}
            >
                {isLoading ? <Loader2 className="animate-spin h-4 w-4" /> : <><span>{t("auth.signIn.submit")}</span><ArrowRight className="ms-2 h-4 w-4 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200" /></>}
            </Button>
        </form>
    );
}
