
/**
 * GEN-05 — Shared URL pagination rules.
 *
 * Backend lists use positive integer page numbers
 * and return 10 records per page.
 *
 * This helper only validates the requested page.
 * It does not replace backend validation.
 */

export function pageFromQuery(
  value: string | string[] | undefined,
): number {
  const raw = Array.isArray(value)
    ? value[0]
    : value;

  if (typeof raw !== "string") {
    return 1;
  }

  const normalized = raw.trim();

  // Accept only positive decimal integers.
  if (!/^[0-9]+$/.test(normalized)) {
    return 1;
  }

  const page = Number(normalized);

  if (!Number.isSafeInteger(page) || page < 1) {
    return 1;
  }

  return page;
}
