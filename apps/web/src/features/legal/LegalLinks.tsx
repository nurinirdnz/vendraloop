import { Link } from "react-router-dom";
import { useLanguage } from "../../i18n/LanguageContext";
import { PRIVACY_PATH, TERMS_PATH } from "./documents";

const LINK = "rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Opens documents separately so the current form or acceptance dialog stays available. */
export function LegalLinks() {
  const { language, t } = useLanguage();
  const locale = language === "ms" ? "?lang=ms" : "";
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Link to={TERMS_PATH + locale} target="_blank" rel="noopener" className={LINK}>{t.legal.terms}</Link>
      <span aria-hidden="true">·</span>
      <Link to={PRIVACY_PATH + locale} target="_blank" rel="noopener" className={LINK}>{t.legal.privacy}</Link>
      <span className="sr-only">{t.legal.opensNewTab}</span>
    </p>
  );
}
