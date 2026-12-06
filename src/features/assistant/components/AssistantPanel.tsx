/**
 * ============================================================================
 * AI ASSISTANT PANEL — v5
 * ============================================================================
 *  - Width/collapse fully controlled by parent (FileShell + ResizablePanel)
 *  - isOpen / onOpen / onClose props replace internal width state
 *  - When collapsed → full-height clickable strip (calls onOpen)
 *  - When open → full tabs UI (h-full w-full, no fixed widths)
 *  - Chat: prompt chips, copy, pin-to-notes, clear chat
 *  - Notes: yellow sticky cards on a dot-grid corkboard, persisted as JSON
 *  - Discussion: the file's public comments / Q&A (everyone, AI or not)
 * ============================================================================
 */

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bot, MessageCircle, MessagesSquare, StickyNote, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { useState, useRef, forwardRef, useImperativeHandle } from "react";
import { useTranslation } from "react-i18next";

import { AssistantChat } from "./AssistantChat";
import { NotesBoard } from "./NotesBoard";
import { DiscussionPanel } from "@/features/files/components/DiscussionPanel";
import { useHasAiAccess } from "@/features/auth/context/AuthContext";
import { ProUpgradeDialog } from "./ProUpgradeDialog";
import type { NotesBoardRef } from "./NotesBoard";

export interface AssistantPanelRef {
    pinToNotes: (content: string) => void;
}

interface AssistantPanelProps {
    fileId?: string;
    fileTitle?: string;
    selectedText?: string;
    /** Controlled by FileShell via ResizablePanel callbacks */
    isOpen?: boolean;
    onOpen?: () => void;
    onClose?: () => void;
    /** Tab to switch to, e.g. "discussion" from a notification's ?tab= link */
    requestedTab?: string | null;
}

const AssistantPanel = forwardRef<AssistantPanelRef, AssistantPanelProps>(function AssistantPanel({
    fileId = "",
    fileTitle: fileTitleProp,
    selectedText = "",
    isOpen = true,
    onOpen,
    onClose,
    requestedTab,
}, ref) {
    const { t } = useTranslation();
    const fileTitle = fileTitleProp || t("assistant.thisFile");
    // Without a subscription the panel is Notes-only: the AI chat isn't rendered at all.
    const hasAiAccess = useHasAiAccess();
    const [selectedTab, setActiveTab] = useState(requestedTab === "discussion" ? "discussion" : hasAiAccess ? "chat" : "notes");
    const activeTab = !hasAiAccess && selectedTab === "chat" ? "notes" : selectedTab;
    const [upgradeOpen, setUpgradeOpen] = useState(false);
    const [noteCount, setNoteCount] = useState(0);
    const notesBoardRef = useRef<NotesBoardRef>(null);

    // The panel outlives route changes between files, so follow the link's
    // tab whenever it (or the file) changes, not only on mount. Adjusted
    // during render rather than in an effect.
    const discussionLink = requestedTab === "discussion" ? fileId : null;
    const [seenDiscussionLink, setSeenDiscussionLink] = useState(discussionLink);
    if (discussionLink !== seenDiscussionLink) {
        setSeenDiscussionLink(discussionLink);
        if (discussionLink !== null) setActiveTab("discussion");
    }

    useImperativeHandle(ref, () => ({
        pinToNotes: (content: string) => {
            notesBoardRef.current?.pinNote(content);
            setActiveTab("notes");
        },
    }));

    return (
        <div className="relative h-full w-full overflow-hidden border-s border-border liquid-glass-heavy border-y-0 border-e-0">
            {!isOpen && (
                <button
                    onClick={onOpen}
                    className="absolute inset-0 w-full flex flex-col items-center justify-center gap-3
                               bg-transparent hover:bg-foreground/5 transition-colors"
                    title={hasAiAccess ? t("assistant.open") : t("assistant.openNotes")}
                    aria-label={hasAiAccess ? t("assistant.open") : t("assistant.openNotes")}
                >
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl
                                    bg-blue-600
                                    shadow-lg shadow-blue-500/20">
                        {hasAiAccess
                            ? <Bot className="h-4 w-4 text-foreground" />
                            : <StickyNote className="h-4 w-4 text-foreground" />}
                    </div>
                    <span
                        className="text-[11px] font-medium text-muted-foreground select-none uppercase tracking-widest"
                        style={{ writingMode: "vertical-rl" }}
                    >
                        {hasAiAccess ? t("assistant.title") : t("assistant.tabs.notes")}
                    </span>
                    <ChevronLeft className="h-4 w-4 text-muted-foreground" />
                </button>
            )}

            <div
                className="flex h-full w-full flex-col transition-opacity duration-150"
                style={{ opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? "auto" : "none" }}
            >
                <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col h-full overflow-hidden">
                    <div className="flex items-center gap-2 px-3 py-3 border-b border-border bg-foreground/5 shrink-0">
                        <TabsList className={`flex-1 grid p-1 ${hasAiAccess ? "grid-cols-3" : "grid-cols-2"}`}>
                            {hasAiAccess && (
                                <TabsTrigger value="chat"
                                    className="gap-1.5 text-xs data-[state=active]:bg-foreground/10 data-[state=active]:text-foreground text-muted-foreground rounded-lg transition-all"
                                >
                                    <MessageCircle className="h-3.5 w-3.5" />{t("assistant.tabs.chat")}
                                </TabsTrigger>
                            )}
                            <TabsTrigger value="notes"
                                className="gap-1.5 text-xs data-[state=active]:bg-foreground/10 data-[state=active]:text-foreground text-muted-foreground rounded-lg transition-all"
                            >
                                <StickyNote className="h-3.5 w-3.5" />{t("assistant.tabs.notes")}
                                {noteCount > 0 && (
                                    <span className="ms-1 text-[10px] bg-yellow-400/80 text-yellow-900 rounded-full px-1.5 font-semibold">
                                        {noteCount}
                                    </span>
                                )}
                            </TabsTrigger>
                            <TabsTrigger value="discussion"
                                className="gap-1.5 text-xs data-[state=active]:bg-foreground/10 data-[state=active]:text-foreground text-muted-foreground rounded-lg transition-all"
                            >
                                <MessagesSquare className="h-3.5 w-3.5" />{t("assistant.tabs.discussion")}
                            </TabsTrigger>
                        </TabsList>

                        <button
                            onClick={onClose}
                            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl
                                       text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-all"
                            title={t("assistant.collapse")}
                            aria-label={t("assistant.collapse")}
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    {!hasAiAccess && (
                        <button
                            onClick={() => setUpgradeOpen(true)}
                            className="flex w-full items-center gap-2 px-3 py-2 border-b border-border text-left text-[12px]
                                       text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors shrink-0"
                        >
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                            <span className="flex-1">{t("assistant.upgrade.hint")}</span>
                            <span className="font-medium text-blue-400">{t("assistant.upgrade.learnMore")}</span>
                        </button>
                    )}

                    {hasAiAccess && (
                        <TabsContent forceMount value="chat" className="data-[state=active]:flex hidden flex-1 flex-col m-0 p-0 overflow-hidden min-h-0">
                            <AssistantChat
                                fileId={fileId}
                                fileTitle={fileTitle}
                                selectedText={selectedText}
                                pinToNotes={(content) => {
                                    notesBoardRef.current?.pinNote(content);
                                    setActiveTab("notes");
                                }}
                            />
                        </TabsContent>
                    )}

                    <TabsContent forceMount value="notes" className="data-[state=active]:flex hidden flex-1 flex-col m-0 p-0 overflow-hidden min-h-0">
                        <NotesBoard
                            ref={notesBoardRef}
                            fileId={fileId}
                            fileTitle={fileTitle}
                            onCountChange={setNoteCount}
                        />
                    </TabsContent>

                    <TabsContent value="discussion" className="data-[state=active]:flex hidden flex-1 flex-col m-0 p-0 overflow-hidden min-h-0">
                        {fileId && <DiscussionPanel key={fileId} fileId={fileId} />}
                    </TabsContent>
                </Tabs>
            </div>
            {!hasAiAccess && <ProUpgradeDialog open={upgradeOpen} onOpenChange={setUpgradeOpen} />}
        </div>
    );
});

export default AssistantPanel;