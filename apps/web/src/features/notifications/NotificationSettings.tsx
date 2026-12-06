import { useEffect, useId, useState, type FormEvent } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import {
  getNotificationPreferences,
  NOTIFICATION_TYPES,
  saveNotificationPreferences,
  type NotificationPreferences,
  type NotificationType,
} from "../../lib/notifications";
import {
  disablePushOnThisDevice,
  enablePushOnThisDevice,
  getPushSupport,
  isPushOnForThisDevice,
  type PushSupport,
} from "../../lib/push";
import { useScrollToHash } from "../../lib/useScrollToHash";
import { isDemoUser } from "../auth/demoAccount";
import { useAuth } from "../auth/useAuth";
import { notificationTypeLabel } from "./NotificationItem";

/** Anchor used by links such as "Choose which alerts reach your phone". */
export const ALERT_SETTINGS_ID = "alert-settings";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 " +
  FOCUS_RING;
const SECONDARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 " +
  FOCUS_RING;
const INPUT_CLASS = "mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-base text-ink sm:text-sm " + FOCUS_RING;

/**
 * Settings card for alerts. Alerts always show under the bell; here the owner
 * can turn on phone alerts for this device (the browser asks for permission
 * only after the button is pressed), choose which kinds reach the phone, set
 * quiet hours (urgent alerts still come) and the language of phone alerts.
 * Saved to `notification_preferences` (owner only, RLS). Hidden for the shared
 * demo account so visitors cannot get each other's alerts.
 */
export function NotificationSettings() {
  const { language, t } = useLanguage();
  const { user } = useAuth();
  const ownerId = user?.id ?? null;
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [support, setSupport] = useState<PushSupport>(() => getPushSupport());
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error" | "sameTimes">("idle");
  const baseId = useId();
  useScrollToHash(ALERT_SETTINGS_ID, prefs !== null || loadError);

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    setLoadError(false);
    getNotificationPreferences(ownerId)
      .then((saved) => {
        if (active) setPrefs(saved);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    isPushOnForThisDevice()
      .then((on) => {
        if (active) setDeviceOn(on);
      })
      .catch(() => {
        if (active) setDeviceOn(false);
      });
    return () => {
      active = false;
    };
  }, [ownerId]);

  if (!user) return null;

  const turnOn = async () => {
    if (!ownerId || !prefs) return;
    setSwitchError(false);
    setIsSwitching(true);
    try {
      const result = await enablePushOnThisDevice();
      if (result === "enabled") {
        // First time: phone alerts follow the language the owner is using now.
        const next = { ...prefs, push_enabled: true, preferred_language: prefs.push_enabled ? prefs.preferred_language : language };
        await saveNotificationPreferences(ownerId, next);
        setPrefs(next);
        setDeviceOn(true);
      }
      setSupport(getPushSupport());
    } catch {
      setSwitchError(true);
    } finally {
      setIsSwitching(false);
    }
  };

  const turnOff = async () => {
    if (!ownerId || !prefs) return;
    setSwitchError(false);
    setIsSwitching(true);
    try {
      const remaining = await disablePushOnThisDevice();
      setDeviceOn(false);
      if (remaining === 0 && prefs.push_enabled) {
        const next = { ...prefs, push_enabled: false };
        await saveNotificationPreferences(ownerId, next);
        setPrefs(next);
      }
    } catch {
      setSwitchError(true);
    } finally {
      setIsSwitching(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ownerId || !prefs) return;
    if (prefs.quiet_hours_start === prefs.quiet_hours_end) {
      setSaveState("sameTimes");
      return;
    }
    setIsSaving(true);
    setSaveState("idle");
    try {
      await saveNotificationPreferences(ownerId, prefs);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    } finally {
      setIsSaving(false);
    }
  };

  const toggleType = (type: NotificationType, wanted: boolean) => {
    if (!prefs) return;
    const muted = new Set(prefs.push_muted_types);
    if (wanted) muted.delete(type);
    else muted.add(type);
    setPrefs({ ...prefs, push_muted_types: NOTIFICATION_TYPES.filter((item) => muted.has(item)) });
    setSaveState("idle");
  };

  const update = (change: Partial<NotificationPreferences>) => {
    if (!prefs) return;
    setPrefs({ ...prefs, ...change });
    setSaveState("idle");
  };

  const renderPhoneSection = () => {
    if (isDemoUser(user)) {
      return <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">{t.notificationSettings.demoOff}</p>;
    }
    if (support === "unsupported" || support === "not_configured") {
      return (
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">
          {support === "unsupported" ? t.notificationSettings.unsupported : t.notificationSettings.notSetUp}
        </p>
      );
    }
    return (
      <div className="mt-3 space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium text-ink" role="status">
          {deviceOn ? (
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          ) : (
            <BellRing className="h-4 w-4 text-muted" aria-hidden="true" />
          )}
          {deviceOn ? t.notificationSettings.phoneOn : t.notificationSettings.phoneOff}
        </p>
        {support === "blocked" && <ErrorBanner message={t.notificationSettings.blocked} />}
        {switchError && <ErrorBanner message={t.notificationSettings.turnOnError} />}
        {deviceOn ? (
          <button type="button" className={SECONDARY_BUTTON} disabled={isSwitching} onClick={() => void turnOff()}>
            {t.notificationSettings.turnOff}
          </button>
        ) : (
          support === "ready" && (
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={isSwitching || prefs === null || deviceOn === null}
              onClick={() => void turnOn()}
            >
              {isSwitching ? t.notificationSettings.turningOn : t.notificationSettings.turnOn}
            </button>
          )
        )}
      </div>
    );
  };

  return (
    <section id={ALERT_SETTINGS_ID} className="scroll-mt-24" aria-labelledby={`${baseId}-title`}>
      <Card>
        <h2 id={`${baseId}-title`} className="text-lg font-bold leading-tight tracking-tight text-ink">
          {t.notificationSettings.title}
        </h2>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{t.notificationSettings.intro}</p>

        {loadError ? (
          <div className="mt-4">
            <ErrorBanner message={t.notificationSettings.loadError} />
          </div>
        ) : prefs === null ? (
          <div className="mt-4">
            <LoadingState message={t.notificationSettings.loading} />
          </div>
        ) : (
          <>
            <h3 className="mt-5 text-base font-bold text-ink">{t.notificationSettings.phoneTitle}</h3>
            {renderPhoneSection()}

            {prefs.push_enabled && !isDemoUser(user) && (
              <form onSubmit={(event) => void save(event)} className="mt-6 space-y-5 border-t border-border pt-5" noValidate>
                <fieldset>
                  <legend className="text-base font-bold text-ink">{t.notificationSettings.whichTitle}</legend>
                  <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.notificationSettings.whichHelp}</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {NOTIFICATION_TYPES.map((type) => (
                      <label key={type} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={!prefs.push_muted_types.includes(type)}
                          onChange={(event) => toggleType(type, event.target.checked)}
                          className={cn("h-4 w-4 accent-primary", FOCUS_RING)}
                        />
                        {notificationTypeLabel(type, t)}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="text-base font-bold text-ink">{t.notificationSettings.quietTitle}</legend>
                  <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={prefs.quiet_hours_enabled}
                      onChange={(event) => update({ quiet_hours_enabled: event.target.checked })}
                      className={cn("h-4 w-4 accent-primary", FOCUS_RING)}
                    />
                    {t.notificationSettings.quietToggle}
                  </label>
                  <p className="max-w-prose text-sm leading-relaxed text-muted">{t.notificationSettings.quietHelp}</p>
                  {prefs.quiet_hours_enabled && (
                    <div className="mt-3 grid max-w-sm grid-cols-2 gap-3">
                      <div>
                        <label htmlFor={`${baseId}-from`} className="block text-sm font-medium text-ink">
                          {t.notificationSettings.quietFrom}
                        </label>
                        <input
                          id={`${baseId}-from`}
                          type="time"
                          required
                          value={prefs.quiet_hours_start}
                          onChange={(event) => update({ quiet_hours_start: event.target.value })}
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label htmlFor={`${baseId}-to`} className="block text-sm font-medium text-ink">
                          {t.notificationSettings.quietTo}
                        </label>
                        <input
                          id={`${baseId}-to`}
                          type="time"
                          required
                          value={prefs.quiet_hours_end}
                          onChange={(event) => update({ quiet_hours_end: event.target.value })}
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  )}
                </fieldset>

                <div className="max-w-sm">
                  <label htmlFor={`${baseId}-language`} className="block text-sm font-medium text-ink">
                    {t.notificationSettings.languageLabel}
                  </label>
                  <select
                    id={`${baseId}-language`}
                    value={prefs.preferred_language}
                    onChange={(event) => update({ preferred_language: event.target.value === "ms" ? "ms" : "en" })}
                    className={INPUT_CLASS}
                  >
                    <option value="en">English</option>
                    <option value="ms">Bahasa Melayu</option>
                  </select>
                </div>

                {saveState === "error" && <ErrorBanner message={t.notificationSettings.saveError} />}
                {saveState === "sameTimes" && <ErrorBanner message={t.notificationSettings.quietSame} />}
                {saveState === "saved" && (
                  <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {t.notificationSettings.saved}
                  </p>
                )}
                <button type="submit" className={PRIMARY_BUTTON} disabled={isSaving}>
                  {isSaving ? t.notificationSettings.saving : t.notificationSettings.save}
                </button>
              </form>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
