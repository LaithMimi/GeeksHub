import LegalPage from "../components/LegalPage";

const PRIVACY_SECTIONS = ["collect", "use", "ai", "providers", "retention", "rights", "contact"] as const;

export default function PrivacyPage() {
    return <LegalPage doc="privacy" sections={PRIVACY_SECTIONS} />;
}
