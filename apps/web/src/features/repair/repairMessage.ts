/** Malaysia's country calling code, added to local numbers that start with 0. */
export const MALAYSIA_COUNTRY_CODE = "60";

/** Shortest and longest phone number WhatsApp accepts, in digits with country code. */
const MIN_PHONE_DIGITS = 8;
const MAX_PHONE_DIGITS = 15;

/** Longest repair person name we save (characters); matches the database check. */
export const MAX_REPAIR_NAME_LENGTH = 60;

/**
 * Turns what the owner typed into the digits-with-country-code format that
 * WhatsApp links need. Accepts spaces, dashes, brackets and a leading "+".
 * A Malaysian local number starting with 0 gets the 60 country code
 * ("012-345 6789" → "60123456789"). Returns null when it is not a usable number.
 */
export function normalizePhone(typed: string): string | null {
  const trimmed = typed.trim();
  if (!/^\+?[\d\s\-()]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  // A local number ("012…") gets Malaysia's code; "+…" already has a country code.
  if (!trimmed.startsWith("+") && digits.startsWith("0")) {
    digits = `${MALAYSIA_COUNTRY_CODE}${digits.slice(1)}`;
  }
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) return null;
  if (digits.startsWith("0")) return null;
  return digits;
}

/** Shows a saved number the way owners read it: "+60123456789". */
export function displayPhone(phone: string): string {
  return `+${phone}`;
}

/** One reported problem to include in the message. */
export interface RepairProblem {
  /** Plain words for the problem, already in the owner's language (e.g. "Warm fridge"). */
  label: string;
  /** When it was reported, already formatted for the owner's language. */
  reportedAt: string;
}

/** Words used in the repair message, in the owner's chosen language. */
export interface RepairMessageCopy {
  /** e.g. "Hi {name}, my vending machine needs a repair." */
  greeting: string;
  /** e.g. "Machine: {machine} ({code}), {location}" */
  machineLine: string;
  /** e.g. "Problem(s):" */
  problemsTitle: string;
  /** e.g. "{problem} (reported {time})" */
  problemLine: string;
  /** e.g. "When can you come? Thank you." */
  closing: string;
}

/** Fills `{name}` placeholders. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

/**
 * Writes the WhatsApp message to the repair person: a greeting, which machine
 * and where, each open problem with when it was reported, and a closing ask.
 */
export function buildRepairMessage(
  copy: RepairMessageCopy,
  contactName: string,
  machine: { name: string; code: string; location: string },
  problems: RepairProblem[],
): string {
  const lines = [
    fill(copy.greeting, { name: contactName }),
    "",
    fill(copy.machineLine, {
      machine: machine.name,
      code: machine.code,
      location: machine.location,
    }),
    copy.problemsTitle,
    ...problems.map(
      (problem) =>
        `- ${fill(copy.problemLine, { problem: problem.label, time: problem.reportedAt })}`,
    ),
    "",
    copy.closing,
  ];
  return lines.join("\n");
}

/** WhatsApp link that opens a chat with the repair person, message ready to check and send. */
export function buildRepairWhatsAppUrl(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
