import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLanguage } from "@/shared/hooks/useLanguage";
import SignInForm from "@/features/auth/components/forms/SignInForm";
import SignUpForm from "@/features/auth/components/forms/SignUpForm";
import ForgotForm from "@/features/auth/components/forms/ForgotForm";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import BrandLogo from "@/shared/components/BrandLogo";
import { brand } from "@/config/brand";
import { useMediaQuery } from "@/shared/hooks/useMediaQuery";

export default function SlidingAuth() {
    const { t } = useTranslation();
    const { dir } = useLanguage();
    const [isSignUp, setIsSignUp] = useState(false);
    const [isForgot, setIsForgot] = useState(false);
    // Render one layout only: mounting both (and hiding one with CSS) duplicated
    // every form field id, which broke label association on desktop.
    const isDesktop = useMediaQuery("(min-width: 768px)");

    // When the user switches panels, the button they pressed becomes inert, so
    // move focus to the first field of the panel that slid in.
    const signInPanelRef = useRef<HTMLDivElement>(null);
    const signUpPanelRef = useRef<HTMLDivElement>(null);
    const switchedByUser = useRef(false);
    const switchTo = (signUp: boolean) => {
        switchedByUser.current = true;
        setIsSignUp(signUp);
    };
    useEffect(() => {
        if (!switchedByUser.current || !isDesktop) return;
        const panel = (isSignUp ? signUpPanelRef : signInPanelRef).current;
        panel?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    }, [isSignUp, isDesktop]);

    if (!isDesktop) {
        return (
            <div className="min-h-screen w-full flex items-center justify-center bg-muted/20 p-4">
                <div className="w-full max-w-sm bg-card rounded-lg shadow-xl p-6 flex flex-col animate-in fade-in zoom-in-95 duration-300 border border-border">
                    <div className="flex items-center gap-3 mb-6">
                        <BrandLogo className="w-12 h-12" />
                        <span className="font-display text-base font-bold text-foreground tracking-[0.15em] uppercase">
                            {brand.name}
                        </span>
                    </div>
                    <div className="flex w-full mb-6 border-b z-10 relative">
                        <Button
                            variant="ghost"
                            onClick={() => setIsSignUp(false)}
                            aria-pressed={!isSignUp}
                            className={cn(
                                "w-1/2 pb-2 rounded-none h-auto px-0 hover:bg-transparent text-center text-base font-medium transition-colors relative justify-center",
                                !isSignUp ? "text-primary-ink hover:text-primary-ink" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {t("auth.signIn.tab")}
                            {!isSignUp && <span className="absolute bottom-0 start-0 w-full h-[2px] bg-primary rounded-t-full" />}
                        </Button>
                        <Button
                            variant="ghost"
                            onClick={() => setIsSignUp(true)}
                            aria-pressed={isSignUp}
                            className={cn(
                                "w-1/2 pb-2 rounded-none h-auto px-0 hover:bg-transparent text-center text-base font-medium transition-colors relative justify-center",
                                isSignUp ? "text-primary-ink hover:text-primary-ink" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {t("auth.signUp.tab")}
                            {isSignUp && <span className="absolute bottom-0 start-0 w-full h-[2px] bg-primary rounded-t-full" />}
                        </Button>
                    </div>

                    <div className="mt-2 min-h-[300px]">
                        {isSignUp ? <SignUpForm /> : <SignInForm />}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div dir="ltr" className="bg-background relative overflow-hidden w-full h-screen">

            {/* Sign Up Container - Left Side when Active */}
            <div
                ref={signUpPanelRef}
                inert={!isSignUp}
                className={cn(
                    "absolute top-0 h-full motion-slide transition-[transform,opacity] [transition-duration:600ms] [transition-timing-function:var(--ease-out)] start-0 w-1/2 opacity-0 z-10",
                    isSignUp && "transform translate-x-[100%] opacity-100 z-50 animate-show"
                )}
            >
                <div dir={dir} className="flex flex-col items-center justify-center h-full text-start bg-background px-12">
                    <div className="w-full max-w-md mx-auto flex flex-col items-start">
                        <BrandLogo className="w-14 h-14 mb-5" />
                        <h1 className="font-bold text-4xl text-foreground tracking-tight">{t("auth.signUp.title")}</h1>
                        <p className="text-muted-foreground mt-2 mb-6">{t("auth.signUp.subtitle")}</p>
                        <div className="w-full">
                            <SignUpForm />
                        </div>
                    </div>
                </div>
            </div>

            {/* Sign In Container - Left Side initially */}
            <div
                ref={signInPanelRef}
                inert={isSignUp}
                className={cn(
                    "absolute top-0 h-full motion-slide transition-[transform,opacity] [transition-duration:600ms] [transition-timing-function:var(--ease-out)] start-0 w-1/2 z-20",
                    isSignUp && "transform translate-x-[100%]"
                )}
            >
                <div dir={dir} className="flex flex-col items-center justify-center h-full text-start bg-background px-12">
                    <div className="w-full max-w-md mx-auto flex flex-col items-start">
                        {isForgot ? (
                            <div className="w-full animate-in fade-in zoom-in-95 duration-300">
                                <ForgotForm onBack={() => setIsForgot(false)} />
                            </div>
                        ) : (
                            <>
                                <BrandLogo className="w-14 h-14 mb-5" />
                                <h1 className="font-bold text-4xl text-foreground tracking-tight">{t("auth.signIn.title")}</h1>
                                <p className="text-muted-foreground mt-2 mb-6">{t("auth.signIn.subtitle")}</p>
                                <div className="w-full">
                                    <SignInForm onForgotPassword={() => setIsForgot(true)} />
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Overlay Container */}
            <div
                className={cn(
                    "absolute top-0 left-1/2 w-1/2 h-full overflow-hidden motion-slide transition-transform [transition-duration:600ms] [transition-timing-function:var(--ease-out)] z-[100]",
                    isSignUp && "transform -translate-x-full"
                )}
                style={{
                    // Clip Path for Trapezoid Diagonal
                    clipPath: isSignUp
                        ? "polygon(0 0, 85% 0, 100% 100%, 0 100%)" // Left Overlay: Right edge diagonal /
                        : "polygon(15% 0, 100% 0, 100% 100%, 0 100%)", // Right Overlay: Left edge diagonal /

                    WebkitClipPath: isSignUp
                        ? "polygon(0 0, 85% 0, 100% 100%, 0 100%)"
                        : "polygon(15% 0, 100% 0, 100% 100%, 0 100%)",

                    transition: "transform 600ms var(--ease-out), clip-path 600ms var(--ease-out), -webkit-clip-path 600ms var(--ease-out)"
                }}
            >
                <div
                    className={cn(
                        "bg-primary text-primary-foreground relative start-[-100%] h-full w-[200%] transform motion-slide transition-transform [transition-duration:600ms] [transition-timing-function:var(--ease-out)]",
                        isSignUp && "transform translate-x-[50%]"
                    )}
                    style={{
                        background: "linear-gradient(135deg, hsl(var(--primary)), hsl(var(--primary-deep)), hsl(var(--primary)))",
                        // Removed skew and counter-skew
                        backfaceVisibility: "hidden",
                    }}
                >
                    {/* Ambient floating shapes */}
                    <div className="auth-floating-shape w-64 h-64 top-[-5%] start-[10%]" />
                    <div className="auth-floating-shape w-48 h-48 bottom-[10%] end-[15%]" />
                    <div className="auth-floating-shape w-32 h-32 top-[40%] start-[45%]" />

                    {/* Overlay Panel Left (Visible when isSignUp is TRUE - showing Sign In Form) */}
                    {/* If isSignUp is TRUE, Overlay is on Left. The "Sign In" option should appear to switch back. */}
                    <div
                        inert={!isSignUp}
                        className={cn(
                            "absolute flex flex-col items-center justify-center text-center top-0 start-0 h-full w-1/2 transform motion-slide transition-transform [transition-duration:600ms] [transition-timing-function:var(--ease-out)] px-20",
                            isSignUp ? "translate-x-0" : "-translate-x-[20%]"
                        )}
                    >
                        <div dir={dir} className="w-full max-w-md mx-auto flex flex-col items-center">
                            <BrandLogo className="w-20 h-20 mb-6" />
                            <h1 className="font-bold text-5xl mb-5 tracking-tight">{t("auth.overlay.signInTitle")}</h1>
                            <p className="text-lg mb-10 text-primary-foreground font-light leading-relaxed max-w-xs">
                                {t("auth.overlay.signInBody")}
                            </p>
                            <Button
                                variant="outline"
                                className="border-primary-foreground/50 text-base text-primary-foreground hover:bg-primary-foreground hover:text-primary bg-transparent rounded-full px-12 py-6 font-bold uppercase tracking-wider transition-all hover:scale-105 active:scale-95"
                                onClick={() => switchTo(false)}
                            >
                                {t("auth.signIn.tab")}
                            </Button>
                        </div>
                    </div>

                    {/* Overlay Panel Right (Visible when isSignUp is FALSE - showing Sign Up Form) */}
                    <div
                        inert={isSignUp}
                        className={cn(
                            "absolute flex flex-col items-center justify-center text-center top-0 h-full w-1/2 end-0 transform motion-slide transition-transform [transition-duration:600ms] [transition-timing-function:var(--ease-out)] px-20",
                            isSignUp ? "translate-x-[20%]" : "translate-x-0"
                        )}
                    >
                        <div dir={dir} className="w-full max-w-md mx-auto flex flex-col items-center">
                            <BrandLogo className="w-20 h-20 mb-6" />
                            <h1 className="font-bold text-5xl mb-5 tracking-tight">{t("auth.overlay.signUpTitle")}</h1>
                            <p className="text-lg mb-10 text-primary-foreground font-light leading-relaxed max-w-xs">
                                {t("auth.overlay.signUpBody")}
                            </p>
                            <Button
                                variant="outline"
                                className="border-primary-foreground/50 text-base text-primary-foreground hover:bg-primary-foreground hover:text-primary bg-transparent rounded-full px-12 py-6 font-bold uppercase tracking-wider transition-all hover:scale-105 active:scale-95"
                                onClick={() => switchTo(true)}
                            >
                                {t("auth.signUp.tab")}
                            </Button>
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
}
