import { Link } from "react-router-dom";
import { Card } from "../components/Card";
import { useLanguage } from "../i18n/LanguageContext";

/** Friendly fallback page for unknown routes. */
export function NotFoundPage() {
  const { t } = useLanguage();

  return (
    <Card>
      <h1 className="text-xl font-bold leading-tight tracking-tight text-ink">
        {t.notFound.title}
      </h1>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">
        {t.notFound.description}
      </p>
      <div className="mt-5">
        <Link
          to="/"
          className="inline-flex cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t.notFound.backHome}
        </Link>
      </div>
    </Card>
  );
}
