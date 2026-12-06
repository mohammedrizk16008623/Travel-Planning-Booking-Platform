import { AuthPage } from "@/features/auth/AuthPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Verify email" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AuthPage mode="verify" searchParams={searchParams} />; }
