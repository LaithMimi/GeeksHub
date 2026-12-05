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

const FEATURES = [
    { icon: MessageCircle, title: "Chat with any file", text: "Ask questions and get answers grounded in the material you're reading." },
    { icon: TextSelect, title: "Explain a selection", text: "Highlight a passage and ask the AI to break it down." },
    { icon: Bot, title: "Course-aware answers", text: "It searches across your course's materials, not just the open file." },
];

interface ProUpgradeDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function ProUpgradeDialog({ open, onOpenChange }: ProUpgradeDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-blue-400" />
                        Unlock the AI study assistant
                    </DialogTitle>
                    <DialogDescription>
                        Pro adds an AI assistant next to every course file.
                    </DialogDescription>
                </DialogHeader>

                <ul className="space-y-3 py-1">
                    {FEATURES.map(({ icon: Icon, title, text }) => (
                        <li key={title} className="flex gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15">
                                <Icon className="h-4 w-4 text-blue-400" />
                            </span>
                            <div>
                                <p className="text-[13px] font-medium text-foreground">{title}</p>
                                <p className="text-[12px] text-muted-foreground leading-relaxed">{text}</p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="rounded-lg border border-border bg-foreground/5 p-3 text-[12px] text-muted-foreground">
                    Online payments are coming soon. Until then, ask a moderator to enable Pro on your account.
                </p>

                <DialogFooter>
                    <Button onClick={() => onOpenChange(false)}>Got it</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
