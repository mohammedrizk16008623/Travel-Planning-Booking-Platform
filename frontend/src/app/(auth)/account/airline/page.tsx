import { AccountPage } from "@/features/auth/AccountPage";
import { AirlineWorkspaceLink } from "@/features/flights/AirlineWorkspaceLink";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Airline moderator dashboard" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <><AccountPage role="airline_moderator" searchParams={searchParams} /><div className="mx-auto -mt-5 mb-12 w-full max-w-7xl px-4 sm:px-6 lg:px-8"><AirlineWorkspaceLink /></div></>; }
