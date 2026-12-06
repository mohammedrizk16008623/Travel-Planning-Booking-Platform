export function passwordError(value: string): string | undefined {
  return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value)
    ? undefined : "Use at least 8 characters, including a letter and a number.";
}
export function emailError(value: string): string | undefined {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? undefined : "Enter a valid email address.";
}
export function tokenError(value: string): string | undefined {
  return /^[a-f0-9]{64}$/.test(value) ? undefined : "Enter the complete 64-character code from your email.";
}
// Official Countries seed, backend/scripts/seed-reference-data.cjs. The API
// checks these again; display currency never changes booking settlement.
export const currencies = ["AED", "EGP", "EUR", "GBP", "JPY", "SAR", "USD"];
