import { useId } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { ApprovalAuditEntry } from "./approvalData";

interface AuditTrailTableProps {
  entries: readonly ApprovalAuditEntry[];
  formatDate: (value: string) => string;
}

/** Displays recent entries read from the append-only audit trail. */
export function AuditTrailTable({ entries, formatDate }: AuditTrailTableProps) {
  const { t } = useLanguage();
  const titleId = useId();
  const copy = t.approvals;
  const actors = {
    owner: copy.owner,
    system_auto: copy.system,
    dex_ingest: copy.fileImport,
  };

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 id={titleId} className="font-semibold">{copy.auditTitle}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{copy.emptyAudit}</p>
      ) : (
        <table aria-labelledby={titleId} className="w-full table-fixed text-left text-sm">
          <thead className="border-b border-border bg-canvas">
            <tr>
              <th scope="col" className="w-[30%] break-words px-2 py-2">{copy.timestamp}</th>
              <th scope="col" className="w-1/4 break-words px-2 py-2">{copy.actor}</th>
              <th scope="col" className="break-words px-2 py-2">{copy.summary}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="break-words px-2 py-2 align-top text-muted">
                  <time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                </td>
                <td className="break-words px-2 py-2 align-top text-muted">{actors[entry.actor]}</td>
                <td className="break-words px-2 py-2 align-top text-ink">{entry.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
