import { Link } from "react-router-dom";
import { LEGAL_EMAIL, PRIVACY_PATH, TERMS_PATH } from "../features/legal/documents";
import { useLanguage } from "../i18n/LanguageContext";

const LINK = "rounded-sm underline decoration-current/40 underline-offset-2 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Compact bilingual legal and contact links for owner and public pages. */
export function AppFooter() {
  const { t } = useLanguage();
  return (
    <footer className="mx-auto mt-8 max-w-7xl px-2 pt-2 text-center text-xs leading-relaxed text-muted">
      <p className="flex flex-col items-center justify-center gap-x-1.5 sm:flex-row sm:flex-wrap">
        <span>{t.footer.copyright}</span>
        <span className="inline-flex items-center gap-x-1.5">
          <span aria-hidden="true" className="hidden sm:inline">|</span>
          <Link to={TERMS_PATH} className={LINK}>{t.legal.terms}</Link>
          <span aria-hidden="true">|</span>
          <Link to={PRIVACY_PATH} className={LINK}>{t.legal.privacy}</Link>
        </span>
      </p>
      <p className="mt-1 break-words">
        {t.legal.contact}{" "}
        <a href={`mailto:${LEGAL_EMAIL}`} className={LINK}>{LEGAL_EMAIL}</a>
      </p>
    </footer>
  );
}
