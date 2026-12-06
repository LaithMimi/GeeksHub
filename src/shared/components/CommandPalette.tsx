import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/features/auth/context/AuthContext"
import { useRecentFiles } from "@/features/files/hooks/useFiles"
import {
    Home,
    BookOpen,
    History,
    Upload,
    Settings,
    LogOut,
    Shield,
    ShieldCheck,
    FileText
} from "lucide-react"

export function CommandPalette() {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const navigate = useNavigate()
    const { user, signOut } = useAuth()
    const { data: recentFiles } = useRecentFiles()

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                setOpen((open) => !open)
            }
        }

        document.addEventListener("keydown", down)
        return () => document.removeEventListener("keydown", down)
    }, [])

    const runCommand = (command: () => void) => {
        setOpen(false)
        command()
    }

    return (
        <CommandDialog open={open} onOpenChange={setOpen}>
            <CommandInput placeholder={t("command.placeholder")} />
            <CommandList>
                <CommandEmpty>{t("command.empty")}</CommandEmpty>

                <CommandGroup heading={t("command.navigation")}>
                    <CommandItem onSelect={() => runCommand(() => navigate("/"))}>
                        <Home className="me-2 h-4 w-4" />
                        {t("nav.dashboard")}
                    </CommandItem>
                    <CommandItem onSelect={() => runCommand(() => navigate("/courses"))}>
                        <BookOpen className="me-2 h-4 w-4" />
                        {t("nav.courses")}
                    </CommandItem>
                    <CommandItem onSelect={() => runCommand(() => navigate("/recent"))}>
                        <History className="me-2 h-4 w-4" />
                        {t("nav.recent")}
                    </CommandItem>
                    <CommandItem onSelect={() => runCommand(() => navigate("/uploads"))}>
                        <Upload className="me-2 h-4 w-4" />
                        {t("nav.uploads")}
                    </CommandItem>
                    <CommandItem onSelect={() => runCommand(() => navigate("/settings"))}>
                        <Settings className="me-2 h-4 w-4" />
                        {t("shell.menu.settings")}
                    </CommandItem>
                </CommandGroup>

                {recentFiles && recentFiles.length > 0 && (
                    <>
                        <CommandSeparator />
                        <CommandGroup heading={t("dashboard.recentFiles")}>
                            {recentFiles.slice(0, 3).map((file) => (
                                <CommandItem
                                    key={file.id}
                                    onSelect={() => runCommand(() => navigate(`/courses/${file?.courseId || "unknown"}/files/${file.id}`))}
                                >
                                    <FileText className="me-2 h-4 w-4" />
                                    <div className="flex flex-col">
                                        <span>{file.title}</span>
                                    </div>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </>
                )}

                <CommandSeparator />

                <CommandGroup heading={t("command.account")}>
                    {(user?.role === "ADMIN" || user?.role === "MODERATOR") && (
                        <CommandItem onSelect={() => runCommand(() => navigate("/admin"))}>
                            <Shield className="me-2 h-4 w-4" />
                            {t("command.adminDashboard")}
                        </CommandItem>
                    )}
                    {user?.role === "MODERATOR" && (
                        <CommandItem onSelect={() => runCommand(() => navigate("/moderator"))}>
                            <ShieldCheck className="me-2 h-4 w-4" />
                            {t("command.moderatorDashboard")}
                        </CommandItem>
                    )}
                    <CommandItem onSelect={() => runCommand(() => signOut())}>
                        <LogOut className="me-2 h-4 w-4" />
                        {t("shell.menu.signOut")}
                    </CommandItem>
                </CommandGroup>

            </CommandList>
        </CommandDialog>
    )
}
