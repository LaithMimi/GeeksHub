import { useState, useCallback, useRef } from "react";
import { useParams } from "react-router-dom";
import { useFile } from "@/features/files/hooks/useFiles";
import FileViewer from "@/features/files/components/FileViewer";
import AssistantPanel from "@/features/assistant/components/AssistantPanel";
import type { AssistantPanelRef } from "@/features/assistant/components/AssistantPanel";
import { useHasAiAccess } from "@/features/auth/context/AuthContext";

export default function FilePage() {
    const { fileId } = useParams();
    const { data: file } = useFile(fileId ?? "");
    const hasAiAccess = useHasAiAccess();

    // ── Bridge: PDF text selection → AI assistant ────────────────────────────
    // FileViewer sets this when the user clicks "Ask AI" on selected text.
    // AssistantPanel consumes it to pre-fill the input.
    // We reset to "" after one render cycle so AssistantPanel's useEffect
    // fires again on the next selection even if the text is identical.
    const [selectedText, setSelectedText] = useState("");

    const handleTextSelect = useCallback((text: string) => {
        setSelectedText(text);
        // Reset on next tick so repeated selections of the same phrase still trigger
        setTimeout(() => setSelectedText(""), 0);
    }, []);

    const [isAssistantOpen, setIsAssistantOpen] = useState(true);
    const assistantRef = useRef<AssistantPanelRef>(null);

    return (
        <div className="flex h-full w-full overflow-hidden">

            {/* File viewer — takes remaining width after assistant panel */}
            <div className="flex-1 min-w-0 overflow-hidden">
                <FileViewer
                    onTextSelect={hasAiAccess ? handleTextSelect : undefined}
                    onPinToNotes={(text) => assistantRef.current?.pinToNotes(text)}
                />
            </div>

            {/* AI assistant — manages its own open/collapsed width internally */}
            <div className={`transition-all duration-300 ease-in-out border-l border-border/20 bg-black/40 backdrop-blur-2xl ${isAssistantOpen ? 'w-[360px]' : 'w-12'}`}>
                <AssistantPanel
                    ref={assistantRef}
                    fileId={fileId}
                    fileTitle={file?.title ?? "this file"}
                    selectedText={selectedText}
                    isOpen={isAssistantOpen}
                    onOpen={() => setIsAssistantOpen(true)}
                    onClose={() => setIsAssistantOpen(false)}
                />
            </div>
        </div>
    );
}
