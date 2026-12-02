import { useLanguage } from "../../i18n/LanguageContext";
import type { ApprovalAuditEntry } from "./approvalData";

interface AuditTrailProps {
  entries: readonly ApprovalAuditEntry[];
  formatDate: (value: string) => string;
}

/** Displays recent entries read from the append-only audit trail. */
export function AuditTrail({ entries, formatDate }: AuditTrailProps) {
  const { t } = useLanguage();
  const copy = t.approvals;
  const actors = {
    owner: copy.owner,
    system_auto: copy.system,
    dex_ingest: copy.fileImport,
  };

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 className="font-semibold">{copy.auditTitle}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{copy.emptyAudit}</p>
      ) : (
        <ul className="divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id} className="space-y-1 py-3">
              <p className="break-words text-sm text-ink">{entry.summary}</p>
              <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                <span>{actors[entry.actor]}</span>
                <time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
