import LegalPage from "../components/LegalPage";

const TERMS_SECTIONS = [
    "eligibility", "content", "conduct", "ai", "availability", "termination", "changes", "contact",
] as const;

export default function TermsPage() {
    return <LegalPage doc="terms" sections={TERMS_SECTIONS} />;
}
