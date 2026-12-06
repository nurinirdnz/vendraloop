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
  const eventLabels = new Map([
    ["approval_approved", copy.approvedStatus],
    ["approval_rejected", copy.rejectedStatus],
    ["csv_audit_ingested", copy.fileImport],
    ["dex_audit_ingested", copy.fileImport],
    ["route_plan_created", copy.routePlanCreated],
    ["route_plan_generated", copy.routePlanGenerated],
    ["approval_replaced", copy.approvalReplaced],
  ]);

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 id={titleId} className="font-semibold">{copy.auditTitle}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{copy.emptyAudit}</p>
      ) : (
        <table aria-labelledby={titleId} className="w-full table-fixed text-left text-xs sm:text-sm">
          <thead className="border-b border-border bg-canvas">
            <tr>
              <th scope="col" className="w-1/3 wrap-anywhere px-1.5 py-2 sm:px-2">{copy.timestamp}</th>
              <th scope="col" className="w-[23%] wrap-anywhere px-1.5 py-2 sm:px-2">{copy.actor}</th>
              <th scope="col" className="wrap-anywhere px-1.5 py-2 sm:px-2">{copy.summary}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="wrap-anywhere px-1.5 py-2 align-top text-muted sm:px-2">
                  <time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                </td>
                <td className="wrap-anywhere px-1.5 py-2 align-top text-muted sm:px-2">{actors[entry.actor]}</td>
                <td className="wrap-anywhere px-1.5 py-2 align-top text-ink sm:px-2">
                  {eventLabels.get(entry.event_type) ?? t.insights.unavailable}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
