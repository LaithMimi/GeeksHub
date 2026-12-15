import ResetPasswordForm from "@/features/auth/components/forms/ResetPasswordForm";
import BrandLogo from "@/shared/components/BrandLogo";
import { brand } from "@/config/brand";

export default function ResetPasswordPage() {
    return (
        <div className="min-h-screen w-full flex flex-col items-center justify-center gap-6 bg-background p-4">
            <div className="flex flex-col items-center gap-2">
                <BrandLogo className="w-14 h-14" />
                <span className="font-display text-base font-bold text-foreground tracking-[0.15em] uppercase">
                    {brand.name}
                </span>
            </div>
            <ResetPasswordForm />
        </div>
    );
}
