import { AuthPage } from "@/features/auth/AuthPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Create an account" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AuthPage mode="register" searchParams={searchParams} />; }
