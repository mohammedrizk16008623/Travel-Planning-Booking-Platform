import { AccountPage } from "@/features/auth/AccountPage";
import { HotelTabs } from "@/features/hotels/manage/workspace";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";

export const metadata = { title: "Account settings" };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <div className={`${ui.page} pb-0 sm:pb-0`}><HotelTabs active="/settings" /></div>
      <AccountPage role="hotel_moderator" searchParams={searchParams} />
    </>
  );
}
