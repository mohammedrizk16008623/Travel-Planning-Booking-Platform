import { FlightStatus } from './schemas/flight.schema';

/** FLT-30. Once the UTC departure time is reached, Scheduled becomes Departed. */
export function effectiveFlightStatus(
  status: FlightStatus,
  departureTimeUtc: Date,
  now = Date.now(),
): FlightStatus {
  return status === FlightStatus.SCHEDULED && departureTimeUtc.getTime() <= now
    ? FlightStatus.DEPARTED
    : status;
}
