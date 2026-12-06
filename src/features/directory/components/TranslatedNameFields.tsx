import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Translations } from "./translations";

/**
 * Optional Hebrew and Arabic names for a major, course or lecturer (C3).
 * Students see the one for their language; blank falls back to the English name.
 */
export function TranslatedNameFields({
    value,
    onChange,
    onEnter,
}: {
    value: Translations;
    onChange: (value: Translations) => void;
    onEnter?: () => void;
}) {
    const { t } = useTranslation();
    const id = useId();
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && onEnter) onEnter();
    };

    return (
        <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <Label htmlFor={`${id}-he`}>{t("directory.translations.he")}</Label>
                    <Input
                        id={`${id}-he`}
                        lang="he"
                        dir="rtl"
                        maxLength={200}
                        value={value.nameHe}
                        onChange={(e) => onChange({ ...value, nameHe: e.target.value })}
                        onKeyDown={onKeyDown}
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={`${id}-ar`}>{t("directory.translations.ar")}</Label>
                    <Input
                        id={`${id}-ar`}
                        lang="ar"
                        dir="rtl"
                        maxLength={200}
                        value={value.nameAr}
                        onChange={(e) => onChange({ ...value, nameAr: e.target.value })}
                        onKeyDown={onKeyDown}
                    />
                </div>
            </div>
            <p className="text-[12px] text-muted-foreground">{t("directory.translations.hint")}</p>
        </div>
    );
}

/** The stored translations as one muted line under the English name, if any. */
export function TranslationsLine({ nameHe, nameAr }: { nameHe?: string | null; nameAr?: string | null }) {
    const parts = [
        nameHe ? <span key="he" lang="he" dir="rtl">{nameHe}</span> : null,
        nameAr ? <span key="ar" lang="ar" dir="rtl">{nameAr}</span> : null,
    ].filter(Boolean);
    if (parts.length === 0) return null;
    return (
        <p className="truncate text-[11px] text-muted-foreground/70">
            {parts.length === 2 ? <>{parts[0]} · {parts[1]}</> : parts[0]}
        </p>
    );
}
