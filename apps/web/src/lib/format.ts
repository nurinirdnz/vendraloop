/**
 * Fills `{name}` placeholders in translated copy, e.g.
 * formatText("Signed in as {email}", { email: "ali@gmail.com" }).
 */
export function formatText(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
