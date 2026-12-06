import { useId, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { AuroraBanner } from "../components/AuroraBanner";
import { Card } from "../components/Card";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { describeAuthError } from "../features/auth/AuthForm";
import { isDemoUser } from "../features/auth/demoAccount";
import { openedFromResetLink } from "../features/auth/resetLink";
import { useAuth } from "../features/auth/useAuth";
import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/cn";
import { getSupabaseClient } from "../lib/supabase";

/** Same rule as sign-up (characters). */
const MIN_PASSWORD_LENGTH = 6;

const INPUT_CLASS =
  "mt-1.5 w-full rounded-md border bg-surface px-3 py-2.5 text-base text-ink sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const LINK_CLASS =
  "font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * `/reset-password`: opened from the "Forgot password?" email. Supabase reads
 * the link and signs the owner in for this one purpose; the owner then types a
 * new password, saved with `auth.updateUser`. When the link has expired or was
 * already used, it says so and offers to send a new link.
 * A guest who opens this address without a reset link (for example a copied
 * address shared in WhatsApp) is sent to Home instead of seeing "expired".
 * The shared demo account gets no form, so a visitor cannot lock others out.
 */
export function ResetPasswordPage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();
  const baseId = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const passwordId = `${baseId}-password`;
  const confirmId = `${baseId}-confirm`;
  const errorId = `${baseId}-error`;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError("");
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldError(t.auth.passwordError);
      return;
    }
    if (password !== confirm) {
      setFieldError(t.auth.confirmPasswordError);
      return;
    }
    setFieldError("");
    const client = getSupabaseClient();
    if (!client) {
      setFormError(t.auth.errorGeneric);
      return;
    }
    setIsSaving(true);
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        setFormError(describeAuthError(error, t));
      } else {
        setIsSaved(true);
      }
    } catch {
      setFormError(t.auth.errorGeneric);
    } finally {
      setIsSaving(false);
    }
  };

  const renderBody = () => {
    if (isConfigured && isLoading) {
      return <LoadingState message={t.auth.checking} />;
    }
    if (!isConfigured || !user) {
      // No reset email behind this visit: nothing expired, so just go Home.
      if (!openedFromResetLink()) {
        return <Navigate to="/" replace />;
      }
      return (
        <div className="space-y-3">
          <ErrorBanner message={t.auth.resetLinkExpired} />
          <Link to="/login?mode=reset" className={LINK_CLASS}>
            {t.auth.requestNewLink}
          </Link>
        </div>
      );
    }
    if (isDemoUser(user)) {
      return (
        <div className="space-y-3">
          <p className="max-w-prose text-sm leading-relaxed text-muted">{t.demoAccount.passwordOff}</p>
          <Link to="/login?mode=signup" className={LINK_CLASS}>
            {t.auth.signUpTab}
          </Link>
        </div>
      );
    }
    if (isSaved) {
      return (
        <div className="space-y-3">
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.auth.newPasswordSaved}
          </p>
          <Link to="/machines" className={LINK_CLASS}>
            {t.auth.goToMachines}
          </Link>
        </div>
      );
    }
    return (
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {formError && <ErrorBanner message={formError} />}
        <div>
          <label htmlFor={passwordId} className="block text-sm font-medium text-ink">
            {t.auth.newPasswordLabel}
          </label>
          <input
            id={passwordId}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? errorId : undefined}
            className={cn(INPUT_CLASS, fieldError ? "border-red-700" : "border-border")}
          />
          <p className="mt-1.5 text-xs text-muted">{t.auth.passwordHelpSignUp}</p>
        </div>
        <div>
          <label htmlFor={confirmId} className="block text-sm font-medium text-ink">
            {t.auth.confirmPasswordLabel}
          </label>
          <input
            id={confirmId}
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? errorId : undefined}
            className={cn(INPUT_CLASS, fieldError ? "border-red-700" : "border-border")}
          />
          {fieldError && (
            <p id={errorId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldError}
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? t.auth.submittingNewPassword : t.auth.submitNewPassword}
        </button>
      </form>
    );
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-5">
      <AuroraBanner title={t.auth.newPasswordTitle} subtitle={t.auth.newPasswordIntro} />
      <div data-reveal="load">
        <Card>{renderBody()}</Card>
      </div>
    </div>
  );
}
