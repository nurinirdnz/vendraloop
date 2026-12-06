import { lazy, Suspense, useEffect, useId, useState } from "react";
import { CheckCircle2, Copy, Printer, QrCode, RefreshCw } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { buildReportLink, getReportToken, renewReportToken } from "../../lib/customerReports";
import { formatText } from "../../lib/format";
import { useIsDemoUser } from "../auth/demoAccount";

const BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/** Attribute value that marks the one sticker the print styles in index.css show. */
const PRINT_ACTIVE = "active";

// The sticker (and the QR library inside it) is only downloaded when an owner
// opens it, so every other visitor, including customers, loads less.
const ReportSticker = lazy(() =>
  import("./ReportSticker").then((module) => ({ default: module.ReportSticker })),
);

interface ReportQrCardProps {
  machineId: string;
  machineName: string;
  machineCode: string;
}

/**
 * "QR sticker for customers" on a machine card. Opened on request, it shows the
 * sticker (QR code plus short words in English and Bahasa Melayu, since any
 * customer may scan it), the link inside the code, and buttons to copy the
 * link, print the sticker, or make a new QR when a sticker is abused (the old
 * one stops working). Making a new QR is hidden in the shared demo account.
 */
export function ReportQrCard({ machineId, machineName, machineCode }: ReportQrCardProps) {
  const { t } = useLanguage();
  const copy = t.reportQr;
  const isDemo = useIsDemoUser();
  const panelId = useId();
  const [sticker, setSticker] = useState<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [isAskingRenew, setIsAskingRenew] = useState(false);
  const [isRenewing, setIsRenewing] = useState(false);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (!isOpen || token) return;
    let active = true;
    setLoadError(false);
    getReportToken(machineId)
      .then((saved) => {
        if (active) setToken(saved);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [isOpen, token, machineId]);

  const link = token ? buildReportLink(token) : "";

  const handleCopy = async (): Promise<void> => {
    setMessage("");
    setActionError("");
    try {
      await navigator.clipboard.writeText(link);
      setMessage(copy.copied);
    } catch {
      setActionError(copy.copyError);
    }
  };

  // Marks this sticker so the print styles show only it, then opens the print dialog.
  const handlePrint = (): void => {
    if (!sticker) return;
    sticker.dataset.printSticker = PRINT_ACTIVE;
    window.addEventListener("afterprint", () => delete sticker.dataset.printSticker, { once: true });
    window.print();
  };

  const handleRenew = async (): Promise<void> => {
    setIsRenewing(true);
    setMessage("");
    setActionError("");
    try {
      setToken(await renewReportToken(machineId));
      setIsAskingRenew(false);
      setMessage(copy.renewed);
    } catch {
      setActionError(copy.renewError);
    } finally {
      setIsRenewing(false);
    }
  };

  return (
    <section aria-labelledby={`${panelId}-title`}>
      <h3 id={`${panelId}-title`} className="flex items-center gap-2 text-base font-bold text-ink">
        <QrCode className="h-4 w-4 text-primary" aria-hidden="true" />
        {copy.title}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{copy.hint}</p>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((open) => !open)}
        className={`mt-3 ${BUTTON}`}
      >
        <QrCode className="h-4 w-4" aria-hidden="true" />
        {isOpen ? copy.hide : copy.show}
      </button>

      {isOpen && (
        <div id={panelId} className="mt-4 space-y-4">
          {loadError && <ErrorBanner message={copy.loadError} />}
          {!loadError && !token && <LoadingState message={copy.loading} />}
          {token && (
            <>
              <Suspense fallback={<LoadingState message={copy.loading} />}>
                <ReportSticker
                  stickerRef={setSticker}
                  link={link}
                  qrLabel={formatText(copy.qrAlt, { machine: machineName })}
                  machineName={machineName}
                  machineCode={machineCode}
                />
              </Suspense>

              <div>
                <p className="text-sm font-semibold text-ink">{copy.linkLabel}</p>
                <p className="mt-1 break-all rounded-md bg-slate-50 px-3 py-2 font-mono text-xs text-ink">
                  {link}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={!sticker}
                  className={PRIMARY_BUTTON}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  {copy.print}
                </button>
                <button type="button" onClick={() => void handleCopy()} className={BUTTON}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  {copy.copy}
                </button>
                {!isDemo && !isAskingRenew && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessage("");
                      setIsAskingRenew(true);
                    }}
                    className={BUTTON}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    {copy.renew}
                  </button>
                )}
              </div>

              {isDemo && <p className="max-w-prose text-sm leading-relaxed text-muted">{copy.renewOff}</p>}

              {isAskingRenew && (
                <div
                  role="group"
                  aria-labelledby={`${panelId}-renew-question`}
                  className="rounded-lg border border-accent/30 bg-accent-soft p-3"
                >
                  <p id={`${panelId}-renew-question`} className="text-sm font-semibold text-ink">
                    {formatText(copy.renewQuestion, { machine: machineName })}
                  </p>
                  <p className="mt-1 max-w-prose text-sm leading-relaxed text-ink">{copy.renewWarning}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRenew()}
                      disabled={isRenewing}
                      className={PRIMARY_BUTTON}
                    >
                      {isRenewing ? copy.renewing : copy.renewConfirm}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAskingRenew(false)}
                      disabled={isRenewing}
                      className={BUTTON}
                    >
                      {copy.renewKeep}
                    </button>
                  </div>
                </div>
              )}

              <div role="status">
                {message && (
                  <p className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {message}
                  </p>
                )}
              </div>
              {actionError && <ErrorBanner message={actionError} />}
            </>
          )}
        </div>
      )}
    </section>
  );
}
