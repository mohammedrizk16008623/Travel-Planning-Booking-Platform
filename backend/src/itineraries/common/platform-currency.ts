/**
 * PAY-04: "All flight and hotel prices, payments and refunds shall use a
 * single platform currency." The team's platform currency is EGP.
 *
 * Booking prices are stored without a currency, so itineraries label them
 * with this one, and never convert them (ITN-18: "Booking prices are not
 * converted").
 */
export const PLATFORM_CURRENCY = 'EGP';
