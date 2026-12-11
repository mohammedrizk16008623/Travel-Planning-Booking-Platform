import { AccountPage } from "@/features/auth/AccountPage";
import { AirlineTabs } from "@/features/flight-bookings/airline/workspace";
import { ui } from "@/features/flight-bookings/ui";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Account settings" };

/** The moderator's own account (ACC), as on the hotel workspace's Account tab. */
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <div className={`${ui.page} pb-0 sm:pb-0`}>
        <AirlineTabs active="/settings" />
      </div>
      <AccountPage role="airline_moderator" searchParams={searchParams} />
    </>
  );
}
