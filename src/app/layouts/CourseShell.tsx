import { Link, Outlet, useParams, useLocation } from "react-router-dom";
import { BookOpen, FileText, ClipboardList, GraduationCap, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useCourse } from "@/features/courses/hooks/useCatalog";
import { useTranslation } from "react-i18next";
import { useLocalizedName } from "@/i18n/catalogName";

const navItems = [
    { path: "materials", labelKey: "course.nav.materials", icon: BookOpen },
    { path: "notes", labelKey: "course.nav.notes", icon: FileText },
    { path: "exams", labelKey: "course.nav.exams", icon: ClipboardList },
];

export default function CourseShell() {
    const { t } = useTranslation();
    const { name: localName } = useLocalizedName();
    const { courseId } = useParams();
    const location = useLocation();

    // Fetch course details
    const safeCourseId = (courseId && courseId !== "undefined") ? courseId : "";
    const { data: course, isLoading } = useCourse(safeCourseId);

    const isActive = (path: string) => {
        return location.pathname.includes(`/${path}`);
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center p-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary-ink" />
            </div>
        )
    }

    if (!course) {
        return (
            <div className="p-8 text-center">
                <h2 className="text-xl font-bold">{t("course.notFound.title")}</h2>
                <p>{t("course.notFound.body", { id: courseId })}</p>
                <div className="mt-4">
                    <Link to="/courses" className="text-primary-ink hover:underline">{t("course.backToCourses")}</Link>
                </div>
            </div>
        )
    }

    return (
        <div className="animate-fade-in">
            {/* Course Header — glass surface so it reads like the course cards in both light & dark */}
            <div className="relative overflow-hidden rounded-xl liquid-glass p-6 mb-6">
                {/* Colored accent bar — echoes the course-card accent (only when a course color is set) */}
                {course.color && (
                    <div className={`absolute top-0 start-0 end-0 h-[3px] bg-gradient-to-r ${course.color} opacity-70`} />
                )}
                <div className="relative z-10">
                    <div className="flex items-center gap-2 mb-2">
                        <Badge variant="secondary" className="bg-blue-500/10 text-blue-500 border border-blue-500/20">
                            <GraduationCap className="h-3 w-3 me-1" />
                            {course.code}
                        </Badge>
                        {course.term && <span className="text-muted-foreground text-sm">{course.term}</span>}
                    </div>
                    <h1 className="text-2xl font-bold text-foreground" dir="auto">{localName(course)}</h1>
                </div>

                {/* Decorative glow */}
                <div className="absolute top-0 right-0 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl translate-x-1/2 -translate-y-1/2" />
            </div>

            {/* Course Navigation */}
            <nav className="flex gap-2 mb-6 border-b pb-4">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = isActive(item.path);
                    return (
                        <Link
                            key={item.path}
                            to={item.path}
                            className={cn(
                                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
                                active
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                            )}
                        >
                            <Icon className="h-4 w-4" />
                            {t(item.labelKey)}
                        </Link>
                    );
                })}
            </nav>

            {/* Course Content */}
            <Outlet />
        </div>
    );
}
