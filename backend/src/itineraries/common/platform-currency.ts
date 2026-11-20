/**
 * PAY-04: "All flight and hotel prices, payments and refunds shall use a
 * single platform currency." The team's platform currency is EGP.
 *
 * Catalog prices are entered in EGP, and new bookings snapshot this code.
 * Itinerary summaries do not convert booking prices (ITN-18).
 */
export const PLATFORM_CURRENCY = 'EGP';
