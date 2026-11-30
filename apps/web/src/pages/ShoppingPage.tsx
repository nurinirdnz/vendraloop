import { ShoppingBasket } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useLanguage } from "../i18n/LanguageContext";

/** Restock shopping-list route shell awaiting Phase 2 machine inventory records. */
export function ShoppingPage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.shopping.title}
      </h1>
      <EmptyState
        icon={ShoppingBasket}
        title={t.shopping.emptyTitle}
        description={t.shopping.emptyDescription}
        actionLabel={t.shopping.emptyAction}
        actionTo="/machines"
      />
    </div>
  );
}
