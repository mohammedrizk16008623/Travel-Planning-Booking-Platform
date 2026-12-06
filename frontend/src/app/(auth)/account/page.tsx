import { AccountPage } from "@/features/auth/AccountPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Your account" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AccountPage searchParams={searchParams} />; }
