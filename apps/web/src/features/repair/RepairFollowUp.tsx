import { useId, useState, type FormEvent } from "react";
import { CheckCircle2, MessageCircle, Pencil, UserRound } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { useRepairContact } from "./RepairContactContext";
import {
  buildRepairMessage,
  buildRepairWhatsAppUrl,
  displayPhone,
  MAX_REPAIR_NAME_LENGTH,
  normalizePhone,
  type RepairProblem,
} from "./repairMessage";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

interface RepairFollowUpProps {
  machine: { name: string; code: string; location: string };
  /** The machine's open problems, in the owner's words, newest first. */
  problems: RepairProblem[];
}

const INPUT_CLASS =
  "mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Next step after a problem is reported: send the owner's repair person a ready
 * WhatsApp message about this machine. If no repair person is saved yet, asks
 * for a name and phone number first (saved to the owner's account, shared by
 * every machine). Shows nothing when there are no open problems or when used
 * outside `RepairContactProvider`.
 */
export function RepairFollowUp({ machine, problems }: RepairFollowUpProps) {
  const { t } = useLanguage();
  const isDemo = useIsDemoUser();
  const copy = t.repair;
  const shared = useRepairContact();
  const formId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [nameText, setNameText] = useState("");
  const [phoneText, setPhoneText] = useState("");
  const [nameError, setNameError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  if (!shared || problems.length === 0) return null;
  const { contact, status, save } = shared;

  const openForm = (): void => {
    setNameText(contact?.name ?? "");
    setPhoneText(contact ? displayPhone(contact.phone) : "");
    setNameError("");
    setPhoneError("");
    setSaveError("");
    setJustSaved(false);
    setIsEditing(true);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isDemo) return;
    const name = nameText.trim();
    const phone = normalizePhone(phoneText);
    setNameError(name === "" ? copy.nameRequired : "");
    setPhoneError(phone === null ? copy.phoneInvalid : "");
    if (name === "" || phone === null) return;
    setIsSaving(true);
    setSaveError("");
    try {
      await save({ name, phone });
      setIsEditing(false);
      setJustSaved(true);
    } catch {
      setSaveError(copy.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const renderBody = () => {
    if (status === "loading") return <LoadingState message={copy.loading} />;
    if (status === "error") return <ErrorBanner message={copy.loadError} />;

    if (!contact || isEditing) {
      return (
        <form onSubmit={(event) => void handleSave(event)} noValidate className="mt-2 space-y-3">
          {!contact && <p className="max-w-prose text-sm leading-relaxed text-muted">{copy.setupHint}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-name`} className="block text-sm font-medium text-ink">
                {copy.nameLabel}
              </label>
              <input
                id={`${formId}-name`}
                type="text"
                autoComplete="off"
                maxLength={MAX_REPAIR_NAME_LENGTH}
                value={nameText}
                onChange={(event) => setNameText(event.target.value)}
                aria-invalid={nameError !== ""}
                aria-describedby={nameError ? `${formId}-name-error` : undefined}
                className={INPUT_CLASS}
              />
              {nameError && (
                <p id={`${formId}-name-error`} className="mt-1 text-xs text-red-700">
                  {nameError}
                </p>
              )}
            </div>
            <div>
              <label htmlFor={`${formId}-phone`} className="block text-sm font-medium text-ink">
                {copy.phoneLabel}
              </label>
              <input
                id={`${formId}-phone`}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="012-345 6789"
                value={phoneText}
                onChange={(event) => setPhoneText(event.target.value)}
                aria-invalid={phoneError !== ""}
                aria-describedby={`${formId}-phone-help`}
                className={INPUT_CLASS}
              />
              <p
                id={`${formId}-phone-help`}
                className={phoneError ? "mt-1 text-xs text-red-700" : "mt-1 text-xs text-muted"}
              >
                {phoneError || copy.phoneHint}
              </p>
            </div>
          </div>
          {saveError && <ErrorBanner message={saveError} />}
          <div className="flex flex-wrap gap-2">
            {isDemo ? (
              <DemoViewOnlyNote />
            ) : (
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? copy.saving : copy.save}
            </button>
            )}
            {contact && (
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {copy.cancel}
              </button>
            )}
          </div>
        </form>
      );
    }

    const message = buildRepairMessage(
      {
        greeting: copy.msgGreeting,
        machineLine: copy.msgMachine,
        problemsTitle: copy.msgProblems,
        problemLine: copy.msgProblemLine,
        closing: copy.msgClosing,
      },
      contact.name,
      machine,
      problems,
    );

    return (
      <div className="mt-2 space-y-3">
        {justSaved && (
          <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {copy.saved}
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
          <UserRound className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="font-medium">{contact.name}</span>
          <span className="tabular-nums text-muted">{displayPhone(contact.phone)}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={buildRepairWhatsAppUrl(contact.phone, message)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {formatText(copy.send, { name: contact.name })}
          </a>
          <button
            type="button"
            onClick={openForm}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {copy.change}
          </button>
        </div>
        <p className="max-w-prose text-xs leading-relaxed text-muted">{copy.sendHint}</p>
      </div>
    );
  };

  return (
    <section aria-labelledby={`${formId}-title`} className="mt-4 rounded-xl border border-border bg-canvas p-4">
      <h4 id={`${formId}-title`} className="text-sm font-bold text-ink">
        {copy.title}
      </h4>
      {renderBody()}
    </section>
  );
}
