import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Ban,
  CalendarX,
  CheckCircle2,
  CircleHelp,
  CreditCard,
  Languages,
  Link2Off,
  PackageX,
  Send,
  type LucideIcon,
} from "lucide-react";
import { AppLogo } from "../components/AppLogo";
import { AppFooter } from "../components/AppFooter";
import { Card } from "../components/Card";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { PRIVACY_PATH } from "../features/legal/documents";
import { normalizePhone } from "../features/repair/repairMessage";
import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/cn";
import {
  CUSTOMER_REPORT_CATEGORIES,
  MAX_REPORT_NOTE_LENGTH,
  SubmitReportError,
  getReportMachine,
  isReportToken,
  submitCustomerReport,
  type CustomerReportCategory,
  type ReportMachine,
} from "../lib/customerReports";
import { formatText } from "../lib/format";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover disabled:cursor-wait disabled:opacity-70",
  FOCUS_RING,
);
const FIELD =
  "mt-1.5 block w-full rounded-md border border-border bg-surface px-3 py-2.5 text-base text-ink placeholder:text-slate-400 focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-[invalid=true]:border-red-700";

const CATEGORY_ICONS: Record<CustomerReportCategory, LucideIcon> = {
  not_working: Ban,
  item_stuck: PackageX,
  payment: CreditCard,
  expired_damaged: CalendarX,
  other: CircleHelp,
};

type PageState =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "error" }
  | { kind: "ready"; machine: ReportMachine }
  | { kind: "sent"; machine: ReportMachine; sharedPhone: boolean };

/**
 * Public page a customer opens by scanning the QR sticker on a machine
 * (`/report/:token`). No account and no owner menus: just the machine's name,
 * the problem form, and a thank-you screen. A wrong or replaced sticker shows
 * a plain "This link is not working" message instead of the form.
 */
export function CustomerReportPage() {
  const { token } = useParams<{ token: string }>();
  const { t } = useLanguage();
  const copy = t.customerReport;
  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isReportToken(token)) {
      setState({ kind: "invalid" });
      return;
    }
    let active = true;
    setState({ kind: "loading" });
    getReportMachine(token)
      .then((machine) => {
        if (active) setState(machine ? { kind: "ready", machine } : { kind: "invalid" });
      })
      .catch(() => {
        if (active) setState({ kind: "error" });
      });
    return () => {
      active = false;
    };
  }, [token, attempt]);

  return (
    <div className="flex min-h-screen flex-col text-ink">
      <PublicHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-6 sm:py-10">
        {state.kind === "loading" && <LoadingState message={copy.checking} />}
        {state.kind === "error" && (
          <ErrorBanner
            message={copy.loadError}
            retryLabel={copy.retry}
            onRetry={() => setAttempt((count) => count + 1)}
          />
        )}
        {state.kind === "invalid" && (
          <Card>
            <h1 className="flex items-center gap-2 text-xl font-bold leading-tight tracking-tight">
              <Link2Off className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              {copy.invalidTitle}
            </h1>
            <p className="mt-2 max-w-prose leading-relaxed text-muted">{copy.invalidBody}</p>
          </Card>
        )}
        {state.kind === "ready" && isReportToken(token) && (
          <ReportForm
            token={token}
            machine={state.machine}
            onSent={(sharedPhone) => setState({ kind: "sent", machine: state.machine, sharedPhone })}
            onInvalidLink={() => setState({ kind: "invalid" })}
          />
        )}
        {state.kind === "sent" && (
          <SentMessage
            sharedPhone={state.sharedPhone}
            onSendAnother={() => setState({ kind: "ready", machine: state.machine })}
          />
        )}
      </main>
      <div className="pb-8"><AppFooter /></div>
    </div>
  );
}

/**
 * Thank-you card after a report is saved. Focus moves to its heading once, so
 * screen readers announce that the report was sent.
 */
function SentMessage({ sharedPhone, onSendAnother }: { sharedPhone: boolean; onSendAnother: () => void }) {
  const { t } = useLanguage();
  const copy = t.customerReport;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <Card>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="flex items-center gap-2 text-xl font-bold leading-tight tracking-tight outline-none"
      >
        <CheckCircle2 className="h-6 w-6 shrink-0 text-success" aria-hidden="true" />
        {copy.sentTitle}
      </h1>
      <p className="mt-2 max-w-prose leading-relaxed text-muted">{copy.sentBody}</p>
      {sharedPhone && <p className="mt-1 max-w-prose leading-relaxed text-muted">{copy.sentWithPhone}</p>}
      <button
        type="button"
        onClick={onSendAnother}
        className="mt-5 inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {copy.sendAnother}
      </button>
    </Card>
  );
}

/** Slim header for customers: the VendraLoop name and the language switch only. */
function PublicHeader() {
  const { language, setLanguage, t } = useLanguage();
  const nextLanguage = language === "en" ? "ms" : "en";
  const switchLabel = language === "en" ? t.language.switchToMs : t.language.switchToEn;
  return (
    <header className="glass sticky top-0 z-20 border-b border-black/5">
      <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-3 px-4">
        <span className="flex items-center gap-2.5">
          <AppLogo />
          <span className="font-display text-base font-bold tracking-tight">{t.appName}</span>
        </span>
        <button
          type="button"
          onClick={() => setLanguage(nextLanguage)}
          className={cn(
            "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50",
            FOCUS_RING,
          )}
        >
          <Languages className="h-4 w-4 text-primary" aria-hidden="true" />
          {switchLabel}
        </button>
      </div>
    </header>
  );
}

interface ReportFormProps {
  token: string;
  machine: ReportMachine;
  /** Called after the report is saved; `sharedPhone` is true when a number was sent with it. */
  onSent: (sharedPhone: boolean) => void;
  /** Called when the database says the sticker no longer works (replaced while the form was open). */
  onInvalidLink: () => void;
}

interface FieldErrors {
  category?: string;
  phone?: string;
  consent?: string;
}

/**
 * The problem form: what went wrong (required), a short note and a phone
 * number (both optional). A phone number is only sent with the consent box
 * ticked. A hidden "website" field catches simple spam bots: when it is
 * filled in, the page says thank you but sends nothing.
 */
function ReportForm({ token, machine, onSent, onInvalidLink }: ReportFormProps) {
  const { language, t } = useLanguage();
  const copy = t.customerReport;
  const ids = useId();
  const categoryRef = useRef<HTMLFieldSetElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<CustomerReportCategory | null>(null);
  const [note, setNote] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sendError, setSendError] = useState("");
  const [isSending, setIsSending] = useState(false);

  const hasPhone = phone.trim() !== "";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSendError("");
    const normalizedPhone = hasPhone ? normalizePhone(phone) : null;
    const nextErrors: FieldErrors = {};
    if (!category) nextErrors.category = copy.categoryRequired;
    if (hasPhone && !normalizedPhone) nextErrors.phone = copy.phoneInvalid;
    if (normalizedPhone && !consent) nextErrors.consent = copy.consentRequired;
    setErrors(nextErrors);
    if (nextErrors.category) {
      categoryRef.current?.querySelector("input")?.focus();
      return;
    }
    if (nextErrors.phone) {
      phoneRef.current?.focus();
      return;
    }
    if (nextErrors.consent) {
      consentRef.current?.focus();
      return;
    }
    if (!category) return;

    // A person never sees the hidden field, so text in it means a bot: say thanks, send nothing.
    if (website.trim() !== "") {
      onSent(false);
      return;
    }

    setIsSending(true);
    try {
      await submitCustomerReport({ token, category, note, phone: normalizedPhone, phoneConsent: consent });
      onSent(normalizedPhone !== null);
    } catch (caught) {
      const reason = caught instanceof SubmitReportError ? caught.reason : "failed";
      if (reason === "invalidLink") {
        onInvalidLink();
        return;
      }
      setSendError(reason === "tooMany" ? copy.tooMany : copy.sendError);
      setIsSending(false);
    }
  };

  return (
    <Card>
      <h1 className="text-2xl font-extrabold leading-tight tracking-tight">{copy.pageTitle}</h1>
      <p className="mt-2 font-semibold">{formatText(copy.machineIntro, { machine: machine.name })}</p>
      {machine.locationName && <p className="text-sm text-muted">{machine.locationName}</p>}
      <p className="mt-2 max-w-prose leading-relaxed text-muted">{copy.intro}</p>

      <form noValidate onSubmit={(event) => void handleSubmit(event)} className="mt-6 space-y-6">
        <fieldset
          ref={categoryRef}
          aria-describedby={errors.category ? `${ids}-category-error` : undefined}
        >
          <legend className="text-base font-bold">{copy.categoryLegend}</legend>
          <div className="mt-2 grid gap-2">
            {CUSTOMER_REPORT_CATEGORIES.map((option) => {
              const Icon = CATEGORY_ICONS[option];
              return (
                <label
                  key={option}
                  className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium transition-colors duration-150 hover:bg-slate-50 has-[:checked]:border-primary/50 has-[:checked]:bg-primary-soft has-[:checked]:text-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
                >
                  <input
                    type="radio"
                    name="category"
                    value={option}
                    checked={category === option}
                    onChange={() => {
                      setCategory(option);
                      setErrors((current) => ({ ...current, category: undefined }));
                    }}
                    className="h-4 w-4 shrink-0 accent-primary"
                  />
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {copy[option]}
                </label>
              );
            })}
          </div>
          {errors.category && (
            <p id={`${ids}-category-error`} className="mt-2 text-sm font-medium text-red-700">
              {errors.category}
            </p>
          )}
        </fieldset>

        <div>
          <label htmlFor={`${ids}-note`} className="text-sm font-semibold">
            {copy.noteLabel}
          </label>
          <textarea
            id={`${ids}-note`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={MAX_REPORT_NOTE_LENGTH}
            rows={3}
            aria-describedby={`${ids}-note-hint`}
            className={FIELD}
          />
          <p id={`${ids}-note-hint`} className="mt-1 text-xs text-muted">
            {formatText(copy.noteHint, { max: MAX_REPORT_NOTE_LENGTH })}
          </p>
        </div>

        <div>
          <label htmlFor={`${ids}-phone`} className="text-sm font-semibold">
            {copy.phoneLabel}
          </label>
          <input
            ref={phoneRef}
            id={`${ids}-phone`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              setErrors((current) => ({ ...current, phone: undefined, consent: undefined }));
            }}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={`${ids}-phone-hint${errors.phone ? ` ${ids}-phone-error` : ""}`}
            className={FIELD}
          />
          <p id={`${ids}-phone-hint`} className="mt-1 text-xs text-muted">
            {copy.phoneHint}
          </p>
          {errors.phone && (
            <p id={`${ids}-phone-error`} className="mt-1 text-sm font-medium text-red-700">
              {errors.phone}
            </p>
          )}

          {hasPhone && (
            <div className="mt-3">
              <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
                <input
                  ref={consentRef}
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => {
                    setConsent(event.target.checked);
                    setErrors((current) => ({ ...current, consent: undefined }));
                  }}
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? `${ids}-consent-error` : `${ids}-privacy`}
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                {copy.consentLabel}
              </label>
              <p id={`${ids}-privacy`} className="mt-1 pl-7 text-xs text-muted">
                {copy.privacyNote}
              </p>
              {errors.consent && (
                <p id={`${ids}-consent-error`} className="mt-1 pl-7 text-sm font-medium text-red-700">
                  {errors.consent}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Spam trap: hidden from people and screen readers, so only bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor={`${ids}-website`}>{copy.honeypotLabel}</label>
          <input
            id={`${ids}-website`}
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        {sendError && <ErrorBanner message={sendError} />}

        <p className="text-xs leading-relaxed text-muted">
          {t.legal.customerNotice}{" "}
          <Link to={language === "ms" ? `${PRIVACY_PATH}?lang=ms` : PRIVACY_PATH} target="_blank" rel="noopener"
            className={`rounded-sm text-primary underline underline-offset-2 ${FOCUS_RING}`}>
            {t.legal.privacy}
          </Link>
        </p>
        <button type="submit" disabled={isSending} aria-busy={isSending} className={PRIMARY_BUTTON}>
          <Send className="h-4 w-4" aria-hidden="true" />
          {isSending ? copy.sending : copy.send}
        </button>
      </form>
    </Card>
  );
}
