"use server";

import { cookies } from "next/headers";
import { updateTag } from "next/cache";
import { blogTags } from "@/features/blog/api/tags";
import { errorMessage, responseError } from "@/features/platform/errors";

/** Keep account deactivation and removal from cached public views together. */
export async function deactivateAccount(password: string): Promise<{ ok: boolean; status?: number; message?: string }> {
  if (typeof password !== "string" || !password) return { ok: false, status: 400, message: "Enter your current password." };
  const jar = await cookies();
  try {
    const response = await fetch(`${process.env.BACKEND_URL ?? "http://localhost:3000"}/api/users/me`, {
      method: "DELETE", cache: "no-store",
      headers: { cookie: jar.toString(), "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) return { ok: false, status: response.status, message: (await responseError(response)).message };
    // The backend has revoked the session. Mirror its two cookie paths on
    // this origin because this request ran on the server, not in the browser.
    for (const [name, path] of [["access_token", "/"], ["refresh_token", "/api/auth"]]) {
      jar.set(name, "", { path, maxAge: 0, httpOnly: true, secure: true, sameSite: "lax" });
    }
    updateTag(blogTags.all);
    return { ok: true };
  } catch (error) { return { ok: false, message: errorMessage(error) }; }
}
