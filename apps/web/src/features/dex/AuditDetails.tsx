import { useLanguage } from "../../i18n/LanguageContext";
import type { DexIngestResponse } from "../../types/api";

interface AuditDetailsProps {
  report: DexIngestResponse;
  compact?: boolean;
}

/** Renders parsed counts and faults in the upload result and the matching demo marker. */
export function AuditDetails({ report, compact = false }: AuditDetailsProps) {
  const { language, t } = useLanguage();
  const dex = t.dex;
  const money = new Intl.NumberFormat(language === "ms" ? "ms-MY" : "en-MY", {
    style: "currency",
    currency: "MYR",
  });

  return (
    <div className="min-w-0 space-y-3 break-words text-sm">
      <div>
        <p className="font-semibold">{dex.slots} ({report.parsed_slots.length})</p>
        {report.parsed_slots.length === 0 ? (
          <p className="text-muted">{dex.noSlots}</p>
        ) : (
          <ul className="mt-1 grid gap-2 sm:grid-cols-2">
            {report.parsed_slots.map((slot) => (
              <li key={slot.selection_code} className="min-w-0 rounded-md border border-border px-2.5 py-2">
                <p className="font-medium">{slot.selection_code} · {slot.sku_code}</p>
                <p className="text-muted">
                  {dex.stock}: {slot.estimated_stock ?? dex.stockUnknown}
                  {!compact && ` · ${dex.price}: ${money.format(slot.price_rm)}`}
                </p>
                {!compact && <p className="text-muted">{dex.vends}: {slot.vends_since_reset}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="font-semibold">{dex.faults} ({report.detected_faults.length})</p>
        {report.detected_faults.length === 0 ? (
          <p className="text-muted">{dex.noFaults}</p>
        ) : (
          <ul className="mt-1 space-y-2">
            {report.detected_faults.map((fault, index) => (
              <li key={`${fault.event_code}-${index}`} className="rounded-md bg-accent-soft px-2.5 py-2">
                <p className="font-medium text-accent">{dex[fault.severity]}</p>
                <p>{language === "ms" ? fault.summary_ms : fault.summary_en}</p>
                {!compact && <p className="text-xs text-muted">{fault.event_code}</p>}
                {fault.recommended_spare_part && (
                  <p className="font-medium">{fault.recommended_spare_part}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {!compact && report.warnings.length > 0 && (
        <div>
          <p className="font-semibold">{dex.warnings}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            {report.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
