import "server-only";

import type { MyAirline } from "@/features/flight-bookings/types";
import { ApiError } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";

/**
 * The moderator's own airline, when it is the one in the page's address.
 * The backend refuses every change to another airline, so its forms are not
 * shown either.
 */
export async function ownAirline(airlineId: string): Promise<MyAirline> {
  const airline = await serverApi<MyAirline>("/airlines/mine");
  if (airline.id !== airlineId) throw new ApiError(403, "You can only manage the airline assigned to you.");
  return airline;
}
