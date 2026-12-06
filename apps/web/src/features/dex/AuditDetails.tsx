import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import type { DexIngestResponse } from "../../types/api";

interface AuditDetailsProps {
  report: DexIngestResponse;
  compact?: boolean;
}

/** Shows parsed slot counts and owner-friendly alerts for an audit preview. */
export function AuditDetails({ report, compact = false }: AuditDetailsProps) {
  const { language, t } = useLanguage();
  const dex = t.dex;
  const money = new Intl.NumberFormat(language === "ms" ? "ms-MY" : "en-MY", {
    style: "currency",
    currency: "MYR",
  });
  const faultLabels = new Map([
    ["RULE_COOLING_DRIFT", t.issues.cooling],
    ["COMPRESSOR_TEMP_DRIFT", t.issues.cooling],
    ["RULE_REPEATED_COIL_JAM", t.issues.coil_jam],
    ["RULE_SINGLE_COIL_JAM_WATCH", t.issues.coil_jam],
    ["COIL_101_VEND_JAM", t.issues.coil_jam],
    ["RULE_PAYMENT_MODULE_GLITCH", t.issues.payment],
  ]);

  return (
    <div className="min-w-0 space-y-3 wrap-anywhere text-sm">
      <div>
        <p className="font-semibold">{dex.slots} ({report.parsed_slots.length})</p>
        {report.parsed_slots.length === 0 ? (
          <p className="text-muted">{dex.noSlots}</p>
        ) : (
          <ul className="mt-1 grid gap-2 sm:grid-cols-2">
            {report.parsed_slots.map((slot) => (
              <li key={slot.selection_code} className="min-w-0 rounded-md border border-border px-2.5 py-2">
                <p className="font-medium">{slot.selection_code}</p>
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
                <p>{faultLabels.get(fault.event_code) ?? t.issues.other}</p>
                {fault.recommended_spare_part && (
                  <p className="font-medium">{fault.recommended_spare_part}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {!compact && report.warnings.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-2">
          <p className="font-semibold">{dex.warnings} ({report.warnings.length})</p>
          <StatusBadge tone="warning" label={dex.warning} />
        </div>
      )}
    </div>
  );
}
