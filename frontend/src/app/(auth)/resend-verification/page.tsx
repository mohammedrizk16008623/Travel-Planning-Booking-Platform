import { AuthPage } from "@/features/auth/AuthPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Resend verification" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AuthPage mode="resend" searchParams={searchParams} />; }
