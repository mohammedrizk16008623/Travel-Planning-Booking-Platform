import { AuthPage } from "@/features/auth/AuthPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Forgot password" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AuthPage mode="forgot" searchParams={searchParams} />; }
