import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { getSupabaseClient } from "../../lib/supabase";
import {
  acceptLegalDocuments,
  displaysCurrentDocuments,
  getLegalStatus,
  type LegalStatus,
} from "./legalApi";
import { LegalLinks } from "./LegalLinks";
import { LEGAL_EMAIL } from "./documents";

type LoadState =
  | { phase: "loading" | "error" }
  | { phase: "ready"; status: LegalStatus };

interface AcceptedLegalState {
  status: LegalStatus;
  updateStatus: (status: LegalStatus) => void;
}

const LegalContext = createContext<AcceptedLegalState | null>(null);
const BUTTON =
  "min-h-11 cursor-pointer rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/** Exposes verified legal status to the owner Settings page. */
export function useAcceptedLegalStatus(): AcceptedLegalState | null {
  return useContext(LegalContext);
}

/** Waits for Supabase before mounting owner screens, their requests or the alert subscription. */
export function LegalAccess({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [loaded, setLoaded] = useState<LoadState>({ phase: "loading" });
  const [check, setCheck] = useState(0);

  useEffect(() => {
    let active = true;
    getLegalStatus()
      .then((status) => { if (active) setLoaded({ phase: "ready", status }); })
      .catch(() => { if (active) setLoaded({ phase: "error" }); });
    return () => { active = false; };
  }, [check]);

  const updateStatus = (status: LegalStatus): void => setLoaded({ phase: "ready", status });
  const status = loaded.phase === "ready" ? loaded.status : null;
  const current = status !== null && displaysCurrentDocuments(status);
  if (status && (status.is_demo || (current && status.accepted_at))) {
    return <LegalContext.Provider value={{ status, updateStatus }}>{children}</LegalContext.Provider>;
  }

  // Show only a loading card while checking, so owners who already accepted never see the dialog flash.
  if (loaded.phase === "loading") {
    return <main className="mx-auto max-w-xl p-4"><LoadingState message={t.legal.checking} /></main>;
  }

  const reload = () => {
    setLoaded({ phase: "loading" });
    setCheck((value) => value + 1);
  };
  return (
    <main>
      <AcceptanceDialog
        key={check}
        canAccept={current}
        error={loaded.phase === "error" ? t.legal.checkError : status && !current ? t.legal.reloadError : ""}
        onRetry={loaded.phase === "error" ? reload : undefined}
        onAccepted={updateStatus}
      />
    </main>
  );
}

interface AcceptanceDialogProps {
  canAccept: boolean;
  error: string;
  onRetry?: () => void;
  onAccepted: (status: LegalStatus) => void;
}

/** Keeps the documents and sign-out accessible while private screens are blocked. */
function AcceptanceDialog({ canAccept, error, onRetry, onAccepted }: AcceptanceDialogProps) {
  const { language, setLanguage, t } = useLanguage();
  const id = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState<"accept" | "signOut" | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const keepOpen = (event: Event): void => event.preventDefault();
    element.addEventListener("cancel", keepOpen);
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    heading.current?.focus();
    return () => {
      element.removeEventListener("cancel", keepOpen);
      if (typeof element.close === "function") element.close();
      else element.removeAttribute("open");
    };
  }, []);

  const accept = async (): Promise<void> => {
    if (!checked || !canAccept || pending) return;
    setPending("accept");
    setMessage("");
    try {
      const result = await acceptLegalDocuments();
      if (!result.accepted_at || !displaysCurrentDocuments(result)) throw new Error("No current acceptance");
      onAccepted(result);
    } catch {
      setMessage(t.legal.acceptError);
    } finally {
      setPending(null);
    }
  };

  const signOut = async (): Promise<void> => {
    const client = getSupabaseClient();
    if (!client || pending) return;
    setPending("signOut");
    setMessage("");
    try {
      const result = await client.auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      setMessage(t.legal.signOutError);
    } finally {
      setPending(null);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      aria-describedby={descriptionId}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.preventDefault();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-5 text-ink shadow-xl backdrop:bg-night/45 sm:p-7"
    >
      <div className="space-y-4">
        <h1 ref={heading} tabIndex={-1} id={id} className="text-xl font-extrabold leading-tight">{t.legal.reviewTitle}</h1>
        <p id={descriptionId} className="text-sm leading-relaxed text-muted">{t.legal.reviewHelp}</p>
        <LegalLinks />
        <p className="break-words text-sm leading-relaxed text-muted">
          {t.legal.privacyRequests}{" "}
          <a href={`mailto:${LEGAL_EMAIL}`} className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {LEGAL_EMAIL}
          </a>
        </p>
        {error && <ErrorBanner message={error} retryLabel={t.legal.retry} onRetry={onRetry} />}
        {message && <ErrorBanner message={message} />}
        {canAccept && (
          <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm leading-relaxed">
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            {t.legal.acknowledgement}
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {canAccept && (
            <button type="button" onClick={() => void accept()} disabled={!checked || pending !== null}
              className={`${BUTTON} bg-primary text-white hover:bg-primary-hover`}>
              {pending === "accept" ? t.legal.saving : t.legal.accept}
            </button>
          )}
          <button type="button" onClick={() => void signOut()} disabled={pending !== null}
            className={`${BUTTON} border border-border bg-surface text-ink`}>
            {pending === "signOut" ? t.legal.signingOut : t.legal.signOut}
          </button>
          <button type="button" onClick={() => setLanguage(language === "en" ? "ms" : "en")}
            className={`${BUTTON} text-primary underline underline-offset-2`}>
            {language === "en" ? t.language.switchToMs : t.language.switchToEn}
          </button>
        </div>
      </div>
    </dialog>
  );
}
