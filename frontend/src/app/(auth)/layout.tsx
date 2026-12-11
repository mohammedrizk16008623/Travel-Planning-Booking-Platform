import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PlatformFrame } from "@/features/platform/components";

export const metadata: Metadata = { title: { template: "%s | Travel Platform", default: "Your account | Travel Platform" }, robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Layout({ children }: { children: ReactNode }) { return <PlatformFrame>{children}</PlatformFrame>; }
