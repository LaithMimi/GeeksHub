import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { authService } from "@/features/auth/api/authService";
import { ApiError } from "@/lib/apiClient";

/** Cooldown after a successful (or rate-limited) send. Server caps at 3/hour too. */
export const RESEND_COOLDOWN_SECONDS = 60;
/** Shorter cooldown after a network/server failure, so errors can't be used to spam. */
export const RESEND_ERROR_COOLDOWN_SECONDS = 15;

const STORAGE_PREFIX = "geekshub-resend-verification-until:";

function readUntil(email: string): number {
    try {
        return Number(sessionStorage.getItem(STORAGE_PREFIX + email)) || 0;
    } catch {
        return 0;
    }
}

function writeUntil(email: string, until: number) {
    try {
        sessionStorage.setItem(STORAGE_PREFIX + email, String(until));
    } catch { /* storage unavailable: cooldown still applies in memory */ }
}

function remainingSeconds(until: number): number {
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/**
 * Resend-verification state for one email address.
 *
 * - The cooldown is stored per email in sessionStorage as an absolute deadline,
 *   so it survives re-renders, remounts (switching auth tabs) and reloads.
 * - A ref lock blocks double submits that slip in before `isSending` re-renders.
 * - No state is set after unmount.
 */
export function useResendVerification(email: string | null) {
    const { t } = useTranslation();
    const [isSending, setIsSending] = useState(false);
    const [until, setUntil] = useState(() => (email ? readUntil(email) : 0));
    const [now, setNow] = useState(() => Date.now());
    const inFlight = useRef(false);
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    // Pick up the stored deadline whenever the target email changes.
    const [trackedEmail, setTrackedEmail] = useState(email);
    if (trackedEmail !== email) {
        setTrackedEmail(email);
        setUntil(email ? readUntil(email) : 0); // the ticker refreshes `now`
    }

    // Derived from state only (`now` is refreshed by the ticker), keeping render pure.
    const cooldown = Math.max(0, Math.ceil((until - now) / 1000));
    useEffect(() => {
        if (cooldown <= 0) return;
        const id = setInterval(() => {
            if (mounted.current) setNow(Date.now());
        }, 1000);
        return () => clearInterval(id);
    }, [cooldown > 0]); // eslint-disable-line react-hooks/exhaustive-deps

    const startCooldown = useCallback((target: string, seconds: number) => {
        const deadline = Date.now() + seconds * 1000;
        writeUntil(target, deadline);
        if (mounted.current) {
            setUntil(deadline);
            setNow(Date.now());
        }
    }, []);

    const resend = useCallback(async () => {
        if (!email || inFlight.current || remainingSeconds(readUntil(email)) > 0) return;
        inFlight.current = true;
        setIsSending(true);
        try {
            await authService.resendVerification(email);
            startCooldown(email, RESEND_COOLDOWN_SECONDS);
            if (mounted.current) {
                toast.success(t("auth.resend.sent"), { description: t("auth.resend.sentDesc", { email }) });
            }
        } catch (err) {
            const rateLimited = err instanceof ApiError && err.status === 429;
            startCooldown(email, rateLimited ? RESEND_COOLDOWN_SECONDS : RESEND_ERROR_COOLDOWN_SECONDS);
            if (mounted.current) {
                toast.error(rateLimited ? t("auth.resend.tooMany") : t("auth.resend.failed"));
            }
        } finally {
            inFlight.current = false;
            if (mounted.current) setIsSending(false);
        }
    }, [email, startCooldown, t]);

    return { resend, isSending, cooldown };
}
