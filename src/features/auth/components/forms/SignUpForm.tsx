import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/context/AuthContext";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, Eye, EyeOff, ArrowRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMajors } from "@/features/courses/hooks/useCatalog";
import { toast } from "sonner";
import { FieldError, FormErrorSummary } from "@/shared/components/errors";
import type { AuthError } from "@/features/auth/api/authService";
import { cn } from "@/lib/utils";
import { useLocalizedName } from "@/i18n/catalogName";
import { useBrandVars } from "@/config/brand";

type FieldErrors = Partial<Record<"name" | "email" | "major" | "password" | "confirmPassword", string>>;

export default function SignUpForm() {
    const [isLoading, setIsLoading] = useState(false);
    const [formError, setFormError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [passwordStrength, setPasswordStrength] = useState(0);
    const [majorId, setMajorId] = useState("");
    const { data: majors, isLoading: isMajorsLoading, isError: isMajorsError } = useMajors();

    const getPasswordStrength = (pw: string): number => {
        if (!pw) return 0;
        let score = 0;
        if (pw.length >= 8) score++;
        if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
        if (/\d/.test(pw)) score++;
        if (/[^A-Za-z0-9]/.test(pw)) score++;
        return Math.min(score, 4);
    };

    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const brandVars = useBrandVars();
    const { signUp } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError("");

        const form = e.target as HTMLFormElement;
        const formData = new FormData(form);
        const data = Object.fromEntries(formData);

        // Client-side checks — collected together so we can focus the first
        // invalid field and show every problem at once (not one at a time).
        const errors: FieldErrors = {};
        const email = (data.email as string).toLowerCase().trim();

        if (!email.endsWith("@post.jce.ac.il")) {
            errors.email = t("auth.signUp.errors.email");
        }
        if ((data.password as string).length < 8) {
            errors.password = t("auth.signUp.errors.passwordLength");
        }
        if (data.password !== data.confirmPassword) {
            errors.confirmPassword = t("auth.signUp.errors.passwordMatch");
        }
        if (!majorId) {
            errors.major = t("auth.signUp.errors.major");
        }

        if (Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            // Move focus to the first field that needs attention.
            const firstInvalid = (["name", "email", "password", "confirmPassword"] as const).find((f) => errors[f]);
            if (firstInvalid) form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
            return;
        }

        setFieldErrors({});
        setIsLoading(true);

        try {
            await signUp(data.name as string, data.email as string, data.password as string, data.confirmPassword as string, majorId);
            toast.success(t("auth.signUp.created"), {
                description: t("auth.signUp.createdDesc"),
                duration: 8000,
            });
            navigate("/auth");
        } catch (err) {
            const authErr = err as AuthError;
            setFormError(authErr?.message || t("auth.signUp.failed"));
            setFieldErrors(authErr?.fieldErrors ?? {});
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="flex flex-col items-stretch w-full auth-focus-glow rounded-xl" noValidate>

            <div className="w-full space-y-3">
                <div>
                    <label htmlFor="signup-name" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.fullName")}</label>
                    <Input
                        id="signup-name"
                        name="name"
                        type="text"
                        placeholder={t("auth.fields.fullNamePlaceholder")}
                        className="h-11"
                        required
                        autoFocus
                        maxLength={100}
                        dir="auto"
                        disabled={isLoading}
                        aria-invalid={!!fieldErrors.name || undefined}
                        aria-describedby={fieldErrors.name ? "signup-name-error" : undefined}
                    />
                    <FieldError id="signup-name-error">{fieldErrors.name}</FieldError>
                </div>

                <div>
                    <label htmlFor="signup-email" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.universityEmail")}</label>
                    <Input
                        id="signup-email"
                        name="email"
                        type="email"
                        dir="ltr"
                        placeholder="you@post.jce.ac.il"
                        className="h-11"
                        required
                        disabled={isLoading}
                        aria-invalid={!!fieldErrors.email || undefined}
                        aria-describedby={fieldErrors.email ? "signup-email-error" : undefined}
                    />
                    <FieldError id="signup-email-error">{fieldErrors.email}</FieldError>
                </div>

                <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.major")}</label>
                    <Select value={majorId} onValueChange={(v) => { setMajorId(v); setFieldErrors((p) => ({ ...p, major: undefined })); }} disabled={isMajorsLoading || isMajorsError || isLoading}>
                        <SelectTrigger className="h-11" aria-invalid={!!fieldErrors.major || undefined} aria-describedby={fieldErrors.major ? "signup-major-error" : undefined}>
                            <SelectValue placeholder={isMajorsLoading ? t("auth.fields.majorsLoading") : isMajorsError ? t("auth.fields.majorsError") : t("auth.fields.majorPlaceholder")}>
                                {localName(majors?.find((m) => m.id === majorId))}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {majors?.map((major) => (
                                <SelectItem key={major.id} value={major.id}>
                                    {localName(major)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <FieldError id="signup-major-error">{fieldErrors.major}</FieldError>
                </div>

                <div>
                    <label htmlFor="signup-password" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.password")}</label>
                    <div className="relative">
                        <Input
                            id="signup-password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            placeholder={t("auth.fields.passwordNewPlaceholder")}
                            className="h-11 pe-10"
                            required
                            minLength={8}
                            disabled={isLoading}
                            onChange={(e) => setPasswordStrength(getPasswordStrength(e.target.value))}
                            aria-invalid={!!fieldErrors.password || undefined}
                            aria-describedby={fieldErrors.password ? "signup-password-error" : "password-strength-hint"}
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
                    <div className="strength-meter" role="meter" aria-valuenow={passwordStrength} aria-valuemin={0} aria-valuemax={4} aria-label={t("auth.fields.passwordStrength")} id="password-strength-hint">
                        {[1, 2, 3, 4].map((level) => (
                            <div
                                key={level}
                                className={cn(
                                    "strength-meter-segment",
                                    passwordStrength >= level && (passwordStrength <= 1 ? "weak" : passwordStrength <= 2 ? "medium" : "strong")
                                )}
                            />
                        ))}
                    </div>
                    <FieldError id="signup-password-error">{fieldErrors.password}</FieldError>
                </div>

                <div>
                    <label htmlFor="signup-confirm" className="text-sm font-medium text-foreground mb-1.5 block">{t("auth.fields.confirmPassword")}</label>
                    <div className="relative">
                        <Input
                            id="signup-confirm"
                            name="confirmPassword"
                            type={showConfirmPassword ? "text" : "password"}
                            placeholder={t("auth.fields.confirmPasswordPlaceholder")}
                            className="h-11 pe-10"
                            required
                            minLength={8}
                            disabled={isLoading}
                            aria-invalid={!!fieldErrors.confirmPassword || undefined}
                            aria-describedby={fieldErrors.confirmPassword ? "signup-confirm-error" : undefined}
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
                    <FieldError id="signup-confirm-error">{fieldErrors.confirmPassword}</FieldError>
                </div>
            </div>

            <FormErrorSummary message={formError} autoFocus className="w-full mt-4" />

            <Button
                className="rounded-full w-full px-12 py-6 mt-6 font-semibold uppercase text-sm tracking-wider transition-all active:scale-95 group"
                type="submit"
                disabled={isLoading}
            >
                {isLoading ? <Loader2 className="animate-spin h-4 w-4" /> : <><span>{t("auth.signUp.submit")}</span><ArrowRight className="ms-2 h-4 w-4 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200" /></>}
            </Button>

            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
                <Trans
                    i18nKey="auth.signUp.consent"
                    values={brandVars}
                    components={{
                        terms: <Link to="/terms" target="_blank" className="underline hover:text-foreground" />,
                        privacy: <Link to="/privacy" target="_blank" className="underline hover:text-foreground" />,
                    }}
                />
            </p>
        </form>
    );
}
