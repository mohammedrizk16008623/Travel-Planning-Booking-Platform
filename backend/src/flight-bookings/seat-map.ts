import { CabinClass } from './flight-bookings.constants';

/**
 * FLT-28: the seat layout of one cabin. Flights only store how many seats a
 * cabin has, so the layout is derived from that number: rows numbered from 1
 * within the cabin, a fixed set of seat letters per row, and a last row that
 * may be partly filled. The same capacity always gives the same labels.
 */
const LETTERS: Record<CabinClass, string[]> = {
  [CabinClass.FIRST]: ['A', 'C', 'D', 'F'],
  [CabinClass.BUSINESS]: ['A', 'C', 'D', 'F'],
  [CabinClass.PREMIUM_ECONOMY]: ['A', 'B', 'C', 'D', 'E', 'F'],
  [CabinClass.ECONOMY]: ['A', 'B', 'C', 'D', 'E', 'F'],
};

/** '12A': row number (no leading zero) and seat letter. */
export const SEAT_LABEL = /^[1-9][0-9]{0,2}[A-Z]$/;

export interface CabinLayout {
  /** Seat letters of a full row, e.g. 'ABCDEF'. */
  letters: string[];
  /** Every row with the seats it has. */
  rows: { row: number; seats: string[] }[];
}

export function cabinLayout(
  cabinClass: CabinClass,
  capacity: number,
): CabinLayout {
  const letters = LETTERS[cabinClass] ?? LETTERS[CabinClass.ECONOMY];
  const rows: CabinLayout['rows'] = [];
  for (let placed = 0, row = 1; placed < capacity; row++) {
    const count = Math.min(letters.length, capacity - placed);
    rows.push({ row, seats: letters.slice(0, count).map((l) => `${row}${l}`) });
    placed += count;
  }
  return { letters, rows };
}

/** Every seat label of the cabin. */
export function seatLabels(layout: CabinLayout): Set<string> {
  return new Set(layout.rows.flatMap((r) => r.seats));
}
