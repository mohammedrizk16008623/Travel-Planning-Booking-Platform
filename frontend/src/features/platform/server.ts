import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ApiError, responseError } from "./errors";
import { safeReturnTo } from "./navigation";
import type { Role, User } from "./types";

export async function serverApi<T>(path: string): Promise<T> {
  const jar = await cookies();
  const response = await fetch(`${process.env.BACKEND_URL ?? "http://localhost:3000"}/api${path}`, {
    cache: "no-store",
    headers: { cookie: jar.toString() },
  });
  if (!response.ok) throw await responseError(response);
  return await response.json() as T;
}

const session = cache(() => serverApi<User>("/auth/me"));

export async function requireUser(returnTo: string, roles?: Role[]): Promise<User> {
  let user: User;
  try { user = await session(); }
  catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      // The refresh cookie is scoped to /api/auth, so refresh in the browser.
      redirect(`/session/refresh?next=${encodeURIComponent(safeReturnTo(returnTo))}`);
    }
    throw error;
  }
  if (roles && !roles.includes(user.role)) redirect("/account?denied=1");
  return user;
}
