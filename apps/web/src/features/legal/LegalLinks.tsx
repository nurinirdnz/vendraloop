import { Link } from "react-router-dom";
import { useLanguage } from "../../i18n/LanguageContext";
import { PRIVACY_PATH, TERMS_PATH } from "./documents";

const LINK = "rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Opens documents separately so the current form or acceptance dialog stays available. */
export function LegalLinks() {
  const { t } = useLanguage();
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Link to={TERMS_PATH} target="_blank" rel="noopener" className={LINK}>{t.legal.terms}</Link>
      <span aria-hidden="true">·</span>
      <Link to={PRIVACY_PATH} target="_blank" rel="noopener" className={LINK}>{t.legal.privacy}</Link>
      <span className="sr-only">{t.legal.opensNewTab}</span>
    </p>
  );
}
