import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AppLogo } from "../../components/AppLogo";
import { AppFooter } from "../../components/AppFooter";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import {
  LEGAL_EFFECTIVE_DATE,
  PRIVACY_VERSION,
  TERMS_VERSION,
  legalDocuments,
  type LegalDocument,
} from "./documents";

const LINK =
  "rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Public legal document with an independent header so a blocked owner can review it. */
export function LegalDocumentPage({ document }: { document: LegalDocument }) {
  const { language, setLanguage, t } = useLanguage();
  const [searchParams] = useSearchParams();
  const requestedLanguage = searchParams.get("lang");
  const isTerms = document === "terms";
  const switchLabel = language === "en" ? t.language.switchToMs : t.language.switchToEn;
  const effectiveDate = LEGAL_EFFECTIVE_DATE === null
    ? null
    : new Intl.DateTimeFormat(language === "ms" ? "ms-MY" : "en-MY", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(new Date(LEGAL_EFFECTIVE_DATE));

  useEffect(() => {
    if (requestedLanguage === "en" || requestedLanguage === "ms") setLanguage(requestedLanguage);
  }, [requestedLanguage, setLanguage]);

  return (
    <div className="min-h-screen text-ink">
      <header className="glass border-b border-border">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className={`flex items-center gap-2 font-bold ${LINK}`}>
            <AppLogo />
            {t.appName}
          </Link>
          <button
            type="button"
            onClick={() => setLanguage(language === "en" ? "ms" : "en")}
            className={`min-h-11 px-2 text-sm font-medium text-primary ${LINK}`}
          >
            {switchLabel}
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <article aria-labelledby="legal-document-title" className="space-y-5 rounded-2xl border border-border bg-surface p-5 sm:p-8">
          <h1 id="legal-document-title" className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {isTerms ? t.legal.terms : t.legal.privacy}
          </h1>
          <p className="text-sm text-muted">
            {formatText(t.legal.version, { version: isTerms ? TERMS_VERSION : PRIVACY_VERSION })}
            {" · "}
            {effectiveDate === null
              ? t.legal.effectiveDatePending
              : formatText(t.legal.effectiveDate, { date: effectiveDate })}
          </p>
          {legalDocuments[language][document].map((section) => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-lg font-bold">{section.title}</h2>
              <p className="max-w-prose text-sm leading-relaxed text-muted">{section.body}</p>
            </section>
          ))}
        </article>
      </main>
      <div className="pb-7"><AppFooter /></div>
    </div>
  );
}
