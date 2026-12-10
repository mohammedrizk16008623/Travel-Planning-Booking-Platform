import type { ReactNode } from "react";

import { HotelsShell } from "@/features/hotels/HotelsShell";

export default function HotelsLayout({ children }: { children: ReactNode }) {
  return <HotelsShell>{children}</HotelsShell>;
}
