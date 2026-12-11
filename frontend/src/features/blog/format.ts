/** Formatting helpers that give the same result on the server and in the browser. */

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Login page of the accounts module (Sam). */
/**
 * Link to log in and come back here afterwards (ACC-10): the shared helper,
 * which only allows local return addresses.
 */
export { loginUrl as loginHref } from "@/features/platform/navigation";

export const isObjectId = (value: string) => /^[a-f0-9]{24}$/i.test(value);
