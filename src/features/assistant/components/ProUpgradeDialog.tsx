/**
 * Explains the AI features to users without access and how to get them.
 * Single entry point for the upsell (sidebar Pro card, file-page hint) so the
 * payment checkout can replace the "ask a moderator" step in one place later.
 */
import { Bot, MessageCircle, Sparkles, TextSelect } from "lucide-react";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";

const FEATURES = [
    { icon: MessageCircle, key: "chat" },
    { icon: TextSelect, key: "explain" },
    { icon: Bot, key: "course" },
] as const;

interface ProUpgradeDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function ProUpgradeDialog({ open, onOpenChange }: ProUpgradeDialogProps) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-blue-400" />
                        {t("assistant.upgrade.title")}
                    </DialogTitle>
                    <DialogDescription>
                        {t("assistant.upgrade.description")}
                    </DialogDescription>
                </DialogHeader>

                <ul className="space-y-3 py-1">
                    {FEATURES.map(({ icon: Icon, key }) => (
                        <li key={key} className="flex gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15">
                                <Icon className="h-4 w-4 text-blue-400" />
                            </span>
                            <div>
                                <p className="text-[13px] font-medium text-foreground">{t(`assistant.upgrade.features.${key}.title`)}</p>
                                <p className="text-[12px] text-muted-foreground leading-relaxed">{t(`assistant.upgrade.features.${key}.text`)}</p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="rounded-lg border border-border bg-foreground/5 p-3 text-[12px] text-muted-foreground">
                    {t("assistant.upgrade.payments")}
                </p>

                <DialogFooter>
                    <Button onClick={() => onOpenChange(false)}>{t("assistant.upgrade.gotIt")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
