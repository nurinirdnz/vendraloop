import { useId, useState, type FormEvent } from "react";
import { CirclePlay, Eye, EyeOff, MailCheck } from "lucide-react";
import type { AuthError } from "@supabase/supabase-js";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { getFrontendEnv } from "../../lib/env";
import { formatText } from "../../lib/format";
import { getSupabaseClient } from "../../lib/supabase";
import { PRIVACY_VERSION, TERMS_VERSION } from "../legal/documents";
import { LegalLinks } from "../legal/LegalLinks";

/** "reset" asks only for the email and sends a link to set a new password. */
export type AuthMode = "signIn" | "signUp" | "reset";

/** Page the reset email link opens (see `ResetPasswordPage`). */
export const RESET_PASSWORD_PATH = "/reset-password";

interface AuthFormProps {
  /** Which tab is open first, e.g. "signUp" when coming from a Create account link. */
  initialMode?: AuthMode;
}

interface FieldErrors {
  email?: string;
  password?: string;
  legal?: string;
}

const MIN_PASSWORD_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INPUT_CLASS =
  "mt-1.5 w-full rounded-md border bg-surface px-3 py-2.5 text-base text-ink sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Maps Supabase Auth error codes to plain bilingual owner-facing copy. */
export function describeAuthError(error: AuthError, t: TranslationDictionary): string {
  switch (error.code) {
    case "invalid_credentials":
      return t.auth.errorInvalidCredentials;
    case "user_already_exists":
    case "email_exists":
      return t.auth.errorAlreadyExists;
    case "weak_password":
      return t.auth.errorWeakPassword;
    case "same_password":
      return t.auth.errorSamePassword;
    case "email_not_confirmed":
      return t.auth.errorEmailNotConfirmed;
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return t.auth.errorRateLimit;
    default:
      return t.auth.errorGeneric;
  }
}

/**
 * Accessible email + password form that switches between Sign in, Create
 * account and "Forgot password?" (email only: sends a link that opens
 * `RESET_PASSWORD_PATH`). Session changes are picked up by `useAuth` automatically.
 */
export function AuthForm({ initialMode = "signIn" }: AuthFormProps) {
  const { t } = useLanguage();
  const baseId = useId();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [confirmEmailFor, setConfirmEmailFor] = useState("");
  const [resetSentTo, setResetSentTo] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [demoFilled, setDemoFilled] = useState(false);
  const [acceptsLegal, setAcceptsLegal] = useState(false);
  const demo = getFrontendEnv();

  const emailId = `${baseId}-email`;
  const passwordId = `${baseId}-password`;
  const emailErrorId = `${emailId}-error`;
  const passwordHelpId = `${passwordId}-help`;
  const passwordErrorId = `${passwordId}-error`;
  const legalErrorId = `${baseId}-legal-error`;

  /** Puts the shared demo account's email and password in the form. Signing in still needs the button. */
  const fillDemoAccount = () => {
    setEmail(demo.demoEmail);
    setPassword(demo.demoPassword);
    setFieldErrors({});
    setFormError("");
    setDemoFilled(true);
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setAcceptsLegal(false);
    setDemoFilled(false);
    setFieldErrors({});
    setFormError("");
    setConfirmEmailFor("");
    setResetSentTo("");
  };

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};
    if (!EMAIL_PATTERN.test(email.trim())) {
      errors.email = t.auth.emailError;
    }
    if (mode !== "reset" && password.length < MIN_PASSWORD_LENGTH) {
      errors.password = t.auth.passwordError;
    }
    if (mode === "signUp" && !acceptsLegal) {
      errors.legal = t.legal.acceptanceRequired;
    }
    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const errors = validate();
    setFieldErrors(errors);
    setFormError("");
    setConfirmEmailFor("");
    setResetSentTo("");
    if (errors.email || errors.password || errors.legal) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setFormError(t.auth.errorGeneric);
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      if (mode === "reset") {
        const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}${RESET_PASSWORD_PATH}`,
        });
        if (error) {
          setFormError(describeAuthError(error, t));
        } else {
          // Same message whether or not the account exists, so emails cannot be guessed.
          setResetSentTo(cleanEmail);
        }
      } else if (mode === "signIn") {
        const { error } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setFormError(describeAuthError(error, t));
        }
      } else {
        const { data, error } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              legal_acceptance: {
                accepted: acceptsLegal,
                terms_version: TERMS_VERSION,
                privacy_version: PRIVACY_VERSION,
              },
            },
          },
        });
        if (error) {
          setFormError(describeAuthError(error, t));
        } else if (data.user && data.user.identities?.length === 0) {
          // Supabase hides existing accounts behind an empty identities list.
          setFormError(t.auth.errorAlreadyExists);
        } else if (!data.session) {
          // Email confirmation is switched on: no session until the link is opened.
          setConfirmEmailFor(cleanEmail);
          setPassword("");
        }
      }
    } catch {
      setFormError(t.auth.errorGeneric);
    } finally {
      setIsSubmitting(false);
    }
  };

  const tabClass = (active: boolean) =>
    cn(
      "flex-1 cursor-pointer rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
      active ? "bg-surface text-primary shadow-sm" : "text-muted hover:text-ink",
    );

  const submitLabels: Record<AuthMode, { idle: string; busy: string }> = {
    signIn: { idle: t.auth.submitSignIn, busy: t.auth.submittingSignIn },
    signUp: { idle: t.auth.submitSignUp, busy: t.auth.submittingSignUp },
    reset: { idle: t.auth.submitReset, busy: t.auth.submittingReset },
  };
  const submitLabel = isSubmitting ? submitLabels[mode].busy : submitLabels[mode].idle;
  const linkButtonClass =
    "cursor-pointer rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  return (
    <div className="space-y-4">
      {mode === "reset" ? (
        <div>
          <h2 className="text-base font-bold leading-tight tracking-tight text-ink">
            {t.auth.resetTitle}
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.auth.resetIntro}</p>
        </div>
      ) : (
        <div
          role="group"
          aria-label={t.auth.modeLabel}
          className="flex gap-1 rounded-lg border border-border bg-canvas p-1"
        >
          <button
            type="button"
            aria-pressed={mode === "signIn"}
            onClick={() => switchMode("signIn")}
            className={tabClass(mode === "signIn")}
          >
            {t.auth.signInTab}
          </button>
          <button
            type="button"
            aria-pressed={mode === "signUp"}
            onClick={() => switchMode("signUp")}
            className={tabClass(mode === "signUp")}
          >
            {t.auth.signUpTab}
          </button>
        </div>
      )}

      {confirmEmailFor && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary-soft p-4 text-sm text-ink"
        >
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="max-w-prose leading-relaxed">
            {formatText(t.auth.checkEmail, { email: confirmEmailFor })}
          </p>
        </div>
      )}

      {resetSentTo && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary-soft p-4 text-sm text-ink"
        >
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="max-w-prose leading-relaxed">
            {formatText(t.auth.resetSent, { email: resetSentTo })}
          </p>
        </div>
      )}

      {formError && <ErrorBanner message={formError} />}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        <div>
          <label htmlFor={emailId} className="block text-sm font-medium text-ink">
            {t.auth.emailLabel}
          </label>
          <input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setDemoFilled(false);
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? emailErrorId : undefined}
            className={cn(INPUT_CLASS, fieldErrors.email ? "border-red-700" : "border-border")}
          />
          {fieldErrors.email && (
            <p id={emailErrorId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.email}
            </p>
          )}
        </div>

        {mode !== "reset" && (
          <div>
            <label htmlFor={passwordId} className="block text-sm font-medium text-ink">
              {t.auth.passwordLabel}
            </label>
            <div className="relative">
              <input
                id={passwordId}
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signIn" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setDemoFilled(false);
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={
                  [
                    mode === "signUp" ? passwordHelpId : "",
                    fieldErrors.password ? passwordErrorId : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                className={cn(
                  INPUT_CLASS,
                  "pr-12",
                  fieldErrors.password ? "border-red-700" : "border-border",
                )}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 mt-1.5 inline-flex w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {mode === "signUp" && (
              <p id={passwordHelpId} className="mt-1.5 text-xs text-muted">
                {t.auth.passwordHelpSignUp}
              </p>
            )}
            {fieldErrors.password && (
              <p id={passwordErrorId} className="mt-1.5 text-xs font-medium text-red-700">
                {fieldErrors.password}
              </p>
            )}
            {mode === "signIn" && (
              <p className="mt-2 text-right">
                <button type="button" onClick={() => switchMode("reset")} className={linkButtonClass}>
                  {t.auth.forgotPassword}
                </button>
              </p>
            )}
          </div>
        )}

        {mode === "signUp" && (
          <div className="space-y-2">
            <LegalLinks />
            <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm leading-relaxed text-ink">
              <input
                type="checkbox"
                required
                checked={acceptsLegal}
                onChange={(event) => {
                  setAcceptsLegal(event.target.checked);
                  setFieldErrors((current) => ({ ...current, legal: undefined }));
                }}
                aria-invalid={fieldErrors.legal ? true : undefined}
                aria-describedby={fieldErrors.legal ? legalErrorId : undefined}
                className="mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
              {t.legal.acknowledgement}
            </label>
            {fieldErrors.legal && (
              <p id={legalErrorId} role="alert" className="text-sm text-red-700">{fieldErrors.legal}</p>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitLabel}
        </button>
        {mode === "signIn" && demo.isDemoConfigured && (
          <div className="space-y-2 rounded-lg border border-primary/20 bg-primary-soft/60 p-3">
            <p className="text-sm font-semibold text-ink">{t.auth.demoTitle}</p>
            <p className="max-w-prose text-sm leading-relaxed text-muted">{t.auth.demoHelp}</p>
            <button
              type="button"
              onClick={fillDemoAccount}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-primary/30 bg-surface px-4 py-2 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <CirclePlay className="h-4 w-4" aria-hidden="true" />
              {t.auth.demoFill}
            </button>
            <p role="status" className="text-sm font-medium text-ink">
              {demoFilled ? t.auth.demoFilled : ""}
            </p>
          </div>
        )}
        {mode === "reset" && (
          <p className="text-center">
            <button type="button" onClick={() => switchMode("signIn")} className={linkButtonClass}>
              {t.auth.backToSignIn}
            </button>
          </p>
        )}
      </form>
    </div>
  );
}
