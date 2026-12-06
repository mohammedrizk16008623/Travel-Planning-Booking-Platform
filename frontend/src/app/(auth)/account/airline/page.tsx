import { AccountPage } from "@/features/auth/AccountPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Airline moderator dashboard" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AccountPage role="airline_moderator" searchParams={searchParams} />; }
