import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/features/platform/components";
import { requireUser, serverApi } from "@/features/platform/server";
import type { Role, SearchParams, User } from "@/features/platform/types";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { DeactivateForm, PasswordForm, ProfileForm } from "./ProfileForms";
import { LogoutButton } from "./LogoutButton";

const ROLE_NAMES: Record<Role, string> = { user: "traveller", admin: "administrator", hotel_moderator: "hotel moderator", airline_moderator: "airline moderator" };

export function AccountPage({ searchParams, role }: { searchParams: SearchParams; role?: Role }) {
  return <main className={ui.page}><Suspense fallback={<Loading />}><Account searchParams={searchParams} role={role} /></Suspense></main>;
}
async function Account({ searchParams, role }: { searchParams: SearchParams; role?: Role }) {
  const params = await searchParams;
  const path = role === "hotel_moderator" ? "/account/hotel" : role === "airline_moderator" ? "/account/airline" : "/account";
  await requireUser(path, role ? [role] : undefined);
  const user = await serverApi<User>("/users/me");
  return <div className="space-y-8">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className={ui.title}>{role ? "Account settings" : "Your account"}</h1>
        <p className="mt-2 text-navy/75">Signed in as {user.name}, {ROLE_NAMES[user.role]}.</p>
      </div>
      <LogoutButton />
    </div>
    {params.denied === "1" && <p role="alert" className={ui.error}>You do not have permission to open that workspace.</p>}
    {user.role === "admin" && <Link className={ui.button} href="/admin">Open administration</Link>}
    {role && <p className={`${ui.card} text-navy/70`}>Your moderator account is limited to its assigned {role === "hotel_moderator" ? "hotel" : "airline"}. Contact an administrator if the assignment needs to change.</p>}
    <div className="grid items-start gap-6 lg:grid-cols-2"><ProfileForm user={user} /><div className="space-y-6"><PasswordForm />{user.role === "user" && <DeactivateForm />}</div></div>
  </div>;
}
