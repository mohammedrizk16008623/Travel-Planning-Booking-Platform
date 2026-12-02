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
export const LOGIN_PATH = "/login";

/** Link to log in and come back here afterwards (ACC-10). */
export function loginHref(returnTo: string): string {
  return `${LOGIN_PATH}?next=${encodeURIComponent(returnTo)}`;
}

export const isObjectId = (value: string) => /^[a-f0-9]{24}$/i.test(value);
