import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { authService, type AuthUserDTO } from "@/features/auth/api/authService";
import { SESSION_KEY } from "@/lib/constants";
import { ApiError } from "@/lib/apiClient";
import { logger } from "@/lib/logger";
import type { User, Role } from "@/types/domain";

interface AuthState {
    user: User | null;
    isLoading: boolean;
    error: string | null;
}

interface AuthContextValue extends AuthState {
    signIn: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
    signUp: (name: string, email: string, password: string, confirmPassword: string, majorId: string) => Promise<void>;
    signOut: () => void;
    /** Re-fetch /me, e.g. after the server reports the subscription changed. */
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/** Build the UI User model from the server's auth DTO. */
function mapUser(dto: AuthUserDTO): User {
    return {
        id: dto.id,
        email: dto.email,
        displayName: dto.name,
        role: dto.role as Role,
        avatarInitials: dto.name.charAt(0).toUpperCase(),
        majorId: dto.majorId,
        totalPoints: dto.totalPoints,
        isSubscribed: dto.isSubscribed ?? false,
        createdAt: dto.createdAt,
        // Only database-connection identities can re-confirm with a password.
        hasPassword: dto.auth0Id ? dto.auth0Id.startsWith("auth0|") : undefined,
    };
}

/**
 * Safely read & validate the persisted session. Returns null (and clears the
 * offending entry) on malformed JSON so a corrupted or maliciously crafted
 * value can't crash app boot.
 */
function readStoredSession(): User | null {
    const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<User>;
        if (!parsed || typeof parsed.id !== "string" || typeof parsed.role !== "string") {
            throw new Error("Invalid session shape");
        }
        return parsed as User;
    } catch {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
        return null;
    }
}

/** Persist to whichever storage already holds the session (defaults to session). */
function persistUser(user: User): void {
    const storage = localStorage.getItem(SESSION_KEY) ? localStorage : sessionStorage;
    storage.setItem(SESSION_KEY, JSON.stringify(user));
}

export function AuthProvider({ children }: { children: ReactNode }) {
    // Optimistically render from cache, but start in a loading state so the
    // server verification below resolves before protected routes are trusted.
    const [state, setState] = useState<AuthState>(() => ({
        user: readStoredSession(),
        isLoading: true,
        error: null,
    }));

    // Bumped on every sign-in/sign-out so an in-flight refreshUser() from a
    // previous session can't resurrect a signed-out user or clobber a new login.
    const sessionGen = useRef(0);

    // Boot reconciliation: the server derives identity & role from the HttpOnly
    // JWT cookie, so a tampered localStorage role can never grant access — the
    // authoritative role from /me always overwrites the cached one.
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const verified = mapUser(await authService.getMe());
                if (cancelled) return;
                persistUser(verified);
                setState({ user: verified, isLoading: false, error: null });
            } catch (err) {
                if (cancelled) return;
                if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
                    // Session is invalid/expired — drop any cached identity.
                    localStorage.removeItem(SESSION_KEY);
                    sessionStorage.removeItem(SESSION_KEY);
                    setState({ user: null, isLoading: false, error: null });
                } else {
                    // Network/server error: keep the optimistic cached user (data
                    // endpoints still enforce auth & role server-side) but stop loading.
                    logger.warn("Session verification failed; using cached session", err);
                    setState((s) => ({ ...s, isLoading: false }));
                }
            }
        })();
        return () => { cancelled = true; };
    }, []);

    const signIn = useCallback(async (email: string, password: string, rememberMe: boolean = false) => {
        sessionGen.current++;
        setState((s) => ({ ...s, isLoading: true, error: null }));
        try {
            const { user } = await authService.signIn({ email, password, rememberMe });
            const newUser = mapUser(user);
            if (rememberMe) {
                localStorage.setItem(SESSION_KEY, JSON.stringify(newUser));
                sessionStorage.removeItem(SESSION_KEY);
            } else {
                sessionStorage.setItem(SESSION_KEY, JSON.stringify(newUser));
                localStorage.removeItem(SESSION_KEY);
            }
            setState({
                user: newUser,
                isLoading: false,
                error: null,
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : "An error occurred";
            setState((s) => ({ ...s, isLoading: false, error: message }));
            throw err;
        }
    }, []);

    const signUp = useCallback(async (name: string, email: string, password: string, confirmPassword: string, majorId: string) => {
        setState((s) => ({ ...s, isLoading: true, error: null }));
        try {
            // Create the account in Neon and Auth0. We don't auto-login because
            // email verification is required first.
            await authService.signUp({ name, email, password, passwordConfirm: confirmPassword, majorId });
            setState((s) => ({ ...s, isLoading: false }));
        } catch (err) {
            const message = err instanceof Error ? err.message : "An error occurred";
            setState((s) => ({ ...s, isLoading: false, error: message }));
            throw err;
        }
    }, []);

    const signOut = useCallback(async () => {
        sessionGen.current++;
        try {
            // Tell the backend to delete the HttpOnly cookie
            await authService.signOut();
        } catch (error) {
            logger.error("Failed to sign out from server", error);
        } finally {
            // Wipe frontend state regardless
            localStorage.removeItem(SESSION_KEY);
            sessionStorage.removeItem(SESSION_KEY);
            setState({ user: null, isLoading: false, error: null });
        }
    }, []);

    const refreshUser = useCallback(async () => {
        const gen = sessionGen.current;
        try {
            const verified = mapUser(await authService.getMe());
            if (gen !== sessionGen.current) return; // session changed mid-flight
            persistUser(verified);
            setState((s) => (s.user ? { ...s, user: verified } : s));
        } catch (err) {
            logger.warn("Failed to refresh user", err);
        }
    }, []);

    return (
        <AuthContext.Provider value={{ ...state, signIn, signUp, signOut, refreshUser }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth(): AuthContextValue {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
    return ctx;
}

/** Admin-level privileges. Hierarchy: STUDENT < ADMIN < MODERATOR — moderators inherit admin. */
export function useIsAdmin(): boolean {
    const { user } = useAuth();
    return user?.role === "ADMIN" || user?.role === "MODERATOR";
}

/**
 * AI features (assistant chat, "Ask AI"). Mirrors has_ai_access() in
 * server/utils/auth_utils.py: staff always, everyone else needs a subscription.
 * UI-only — the server enforces the same rule with a 402.
 */
export function useHasAiAccess(): boolean {
    const { user } = useAuth();
    return user?.role === "ADMIN" || user?.role === "MODERATOR" || user?.isSubscribed === true;
}

/** Moderator-only privileges (the top role). */
export function useIsModerator(): boolean {
    const { user } = useAuth();
    return user?.role === "MODERATOR";
}
