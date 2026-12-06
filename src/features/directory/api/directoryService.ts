/**
 * ============================================================================
 * DIRECTORY SERVICE
 * ============================================================================
 *
 * API calls for managing the platform directory — users, lecturers, courses,
 * and lecturer↔course assignment. Used by both the moderator (Users) and admin
 * (Lecturers, Courses) sections. Hierarchy: STUDENT < ADMIN < MODERATOR — the
 * backend gates `/directory/users` and `/directory/stats` to MODERATOR only,
 * while majors/lecturers/courses are ADMIN-level (moderators inherit).
 * Request bodies are camelCase; responses are auto-camelCased.
 * ============================================================================
 */

import { api } from "@/lib/apiClient";
import type { Course, Lecturer, Major, Role } from "@/types/domain";

// -- Types ---------------------------------------------------------------------

export interface DirectoryStats {
    totalUsers: number;
    totalLecturers: number;
    totalCourses: number;
    newUsersThisWeek: number;
}

export interface DirectoryUser {
    id: string;
    name: string;
    email: string;
    role: Role;
    majorId?: string | null;
    majorName?: string | null;
    majorNameHe?: string | null;
    majorNameAr?: string | null;
    totalPoints: number;
    isSubscribed: boolean;
    createdAt: string;
}

export interface LecturerWithCount {
    id: string;
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
    courseCount: number;
}

export interface MajorWithCount {
    id: string;
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
    slug: string;
    courseCount: number;
}

/** English name plus optional translations, as the directory endpoints take them.
 * A blank or null translation clears it. */
export interface NameInput {
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
}

export interface UserFilters {
    search?: string;
    role?: string;
    majorId?: string;
    /** "subscribed" | "free"; omit for all. */
    subscription?: string;
}

export interface UserUpdateInput {
    name?: string;
    // `null` explicitly clears the user's major; omit the key to leave it unchanged.
    majorId?: string | null;
    role?: Role;
    isSubscribed?: boolean;
}

export interface CourseInput {
    code: string;
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
    majorId: string;
    yearId: number;
    semester: number;
    lecturerIds: string[];
}

// -- Stats ---------------------------------------------------------------------

export const fetchDirectoryStats = () => api<DirectoryStats>("/directory/stats");

// -- Users ---------------------------------------------------------------------

export const listUsers = (filters?: UserFilters) => {
    const params = new URLSearchParams();
    if (filters?.search) params.append("search", filters.search);
    if (filters?.role) params.append("role", filters.role);
    if (filters?.majorId) params.append("major_id", filters.majorId);
    if (filters?.subscription) params.append("subscribed", String(filters.subscription === "subscribed"));
    const qs = params.toString();
    return api<DirectoryUser[]>(`/directory/users${qs ? `?${qs}` : ""}`);
};

export const updateUser = (id: string, data: UserUpdateInput) =>
    api<DirectoryUser>(`/directory/users/${id}`, { method: "PUT", body: JSON.stringify(data) });

export const deleteUser = (id: string) =>
    api<void>(`/directory/users/${id}`, { method: "DELETE" });

// -- Majors --------------------------------------------------------------------

export const listMajors = () => api<MajorWithCount[]>("/directory/majors");

export const createMajor = (input: NameInput) =>
    api<Major>("/directory/majors", { method: "POST", body: JSON.stringify(input) });

export const updateMajor = (id: string, input: NameInput) =>
    api<Major>(`/directory/majors/${id}`, { method: "PUT", body: JSON.stringify(input) });

export const deleteMajor = (id: string) =>
    api<void>(`/directory/majors/${id}`, { method: "DELETE" });

// -- Lecturers -----------------------------------------------------------------

export const listLecturers = () => api<LecturerWithCount[]>("/directory/lecturers");

export const createLecturer = (input: NameInput) =>
    api<Lecturer>("/directory/lecturers", { method: "POST", body: JSON.stringify(input) });

export const updateLecturer = (id: string, input: NameInput) =>
    api<Lecturer>(`/directory/lecturers/${id}`, { method: "PUT", body: JSON.stringify(input) });

export const deleteLecturer = (id: string) =>
    api<void>(`/directory/lecturers/${id}`, { method: "DELETE" });

// -- Lecturer ↔ course assignment ---------------------------------------------

export const listLecturerCourses = (lecturerId: string) =>
    api<Course[]>(`/directory/lecturers/${lecturerId}/courses`);

export const assignLecturerCourse = (lecturerId: string, courseId: string) =>
    api<{ message: string }>(`/directory/lecturers/${lecturerId}/courses/${courseId}`, { method: "POST" });

export const unassignLecturerCourse = (lecturerId: string, courseId: string) =>
    api<void>(`/directory/lecturers/${lecturerId}/courses/${courseId}`, { method: "DELETE" });

export const listCourseLecturers = (courseId: string) =>
    api<Lecturer[]>(`/directory/courses/${courseId}/lecturers`);

/** Courses with no assigned lecturer: students can't upload to them. */
export interface UnstaffedCourse {
    id: string;
    code: string;
    name: string;
    nameHe?: string | null;
    nameAr?: string | null;
    major_id: string;
    year_id: number;
    semester: number;
}

export const listUnstaffedCourses = () =>
    api<UnstaffedCourse[]>("/directory/courses/unstaffed");

// -- Courses -------------------------------------------------------------------

export const createCourse = (data: CourseInput) =>
    api<Course>("/directory/courses", { method: "POST", body: JSON.stringify(data) });

export const updateCourse = (id: string, data: Partial<CourseInput>) =>
    api<Course>(`/directory/courses/${id}`, { method: "PUT", body: JSON.stringify(data) });

export const deleteCourse = (id: string) =>
    api<void>(`/directory/courses/${id}`, { method: "DELETE" });
