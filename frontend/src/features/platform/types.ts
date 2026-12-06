export type Role = "user" | "admin" | "hotel_moderator" | "airline_moderator";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  status?: string;
  phone?: string | null;
  preferredCurrency?: string;
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
