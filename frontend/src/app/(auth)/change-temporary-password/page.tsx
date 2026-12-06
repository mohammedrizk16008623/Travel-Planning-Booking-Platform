import { AuthPage } from "@/features/auth/AuthPage";
import type { SearchParams } from "@/features/platform/types";
export const metadata = { title: "Choose your password" };
export default function Page({ searchParams }: { searchParams: SearchParams }) { return <AuthPage mode="temporary" searchParams={searchParams} />; }
