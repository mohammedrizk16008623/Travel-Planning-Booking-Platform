import type { ReactNode } from "react";

import { HotelsShell } from "@/features/hotels/HotelsShell";

export default function HotelBookingsLayout({ children }: { children: ReactNode }) {
  return <HotelsShell>{children}</HotelsShell>;
}
