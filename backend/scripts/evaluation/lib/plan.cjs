/**
 * The Seed List as data: every account, provider, flight, room, booking,
 * itinerary and post the evaluation uses, with the Seed IDs from
 * SP1_Final_Evaluation_Student_Pack.xlsx. Dates are offsets from D.
 */
'use strict';

const DOMAIN = 'example.com'; // reserved for examples: mail never reaches anyone

const traveler = (id, name, extra = {}) => ({
  id, name, role: 'user', email: `${id.toLowerCase()}.traveler@${DOMAIN}`,
  password: `Contrail-${id}-2026`, status: 'active', ...extra,
});

/** Travellers named in the Seed List. */
const TRAVELERS = [
  traveler('U1', 'Laila Hassan', { note: 'Main traveller. Never cancel FB1 or HB2.' }),
  traveler('U2', 'Omar Farouk', { note: 'Second traveller; owns none of U1\'s items.' }),
  traveler('U3', 'Mona Adel', { note: 'Suspended (by the admin, so it is in the audit log).' }),
  traveler('U4', 'Karim Nabil', { note: 'Locked: re-apply the lock right before the slot (reapply.cjs --lock).' }),
  traveler('U5', 'Sara Mostafa', { note: 'Disposable: no upcoming bookings; owns P15, I6, a comment on P2, a review in RV1.' }),
  traveler('U6', 'Youssef Samir', { note: 'For suspension: Confirmed booking FB4 and a published post.' }),
  traveler('U7', 'Nour Khaled', { note: 'For the admin password reset (ADM-S02).' }),
];

const moderator = (id, name, role, provider) => ({
  id, name, role, provider, email: `${id.toLowerCase()}.moderator@${DOMAIN}`,
  password: `Contrail-${id}-2026`, temporaryPassword: `Temp-${id}-2026`, status: 'active',
});

const MODERATORS = [
  moderator('M1', 'Hany Ragab', 'airline_moderator', 'AL1'),
  moderator('M2', 'Ola Wahba', 'airline_moderator', 'AL2'),
  moderator('M3', 'Sherif Lotfy', 'hotel_moderator', 'H1'),
  moderator('M4', 'Mai Soliman', 'hotel_moderator', 'H2'),
  moderator('M5', 'Bassem Fathy', 'airline_moderator', 'AL4'),
];
// H4 has no moderator (the Seed List makes it optional); its rooms are
// written to the database directly, since only an assigned moderator can add
// rooms through the API.

/** Prepared for live creation; NOT seeded. */
const LIVE = {
  newModerator: { email: `new.moderator@${DOMAIN}`, temporaryPassword: 'Welcome-2026a' },
  newTraveler: { email: `new.traveler@${DOMAIN}`, password: 'Contrail-New-2026' },
  airline: { name: 'Red Sea Airways', code: 'RS', logo: 'logo-al3.png' },
  hotel: {
    name: 'Corniche Grand Hotel', address: '12 Corniche El Nil, Garden City', cityId: 'cairo',
    countryCode: 'EG', description: 'Created live during the evaluation.', starClass: 4, photo: 'hotel-new.jpg',
  },
};

const AIRLINES = {
  AL1: { name: 'Nile Air', code: 'NL', logo: 'logo-al1.png' },
  AL2: { name: 'Delta Wings', code: 'DW' },
  AL4: { name: 'Sinai Sky', code: 'SK' },
};

const TIERS = [
  { days: 7, percent: 100 },
  { days: 3, percent: 50 },
  { days: 1, percent: 20 },
];

const economy = (price = 1000, seats = 60) => ({ cabinClass: 'Economy', totalSeats: seats, price, freeBaggageAllowance: 1, maxWeightPerBagKg: 23 });
const business = (price = 2000, seats = 12) => ({ cabinClass: 'Business', totalSeats: seats, price, freeBaggageAllowance: 2, maxWeightPerBagKg: 32 });

/**
 * Flights. `dep`/`arr` are local wall times at each airport; `day` is the
 * offset from D of the local departure date. `past` flights are created in
 * the future, booked, then moved into the past (no API books the past).
 */
const FLIGHTS = {
  F1: { airline: 'AL1', number: 'NL101', from: 'CAI', to: 'LXR', day: 5, dep: '08:00', arrDay: 5, arr: '09:05', cabins: [economy(), business()] },
  F2: { airline: 'AL1', number: 'NL102', from: 'LXR', to: 'CAI', day: 9, dep: '18:00', arrDay: 9, arr: '19:05', cabins: [economy(), business()] },
  F3: { airline: 'AL1', number: 'NL301', from: 'CAI', to: 'RUH', day: 12, dep: '13:00', arrDay: 12, arr: '15:20', cabins: [economy(1200, 1)] },
  F4: { airline: 'AL1', number: 'NL401', from: 'CAI', to: 'DXB', day: 5, dep: '10:00', arrDay: 5, arr: '15:10', cabins: [economy(), business()] },
  // BON-CHG: another flight on F4's route, airline and cabins, the day after,
  // so FB1 or FB3 can be moved to it (FLT-27). It costs more, so the change
  // shows the card payment; moving back shows the refund.
  'F4-ALT': { airline: 'AL1', number: 'NL403', from: 'CAI', to: 'DXB', day: 6, dep: '14:00', arrDay: 6, arr: '19:10', cabins: [economy(1300), business(2400)] },
  F5: { airline: 'AL1', number: 'NL501', from: 'CAI', to: 'LHR', day: 14, dep: '09:30', arrDay: 14, arr: '13:45', cabins: [economy(), business()] },
  F6: { airline: 'AL1', number: 'NL601', from: 'CAI', to: 'CDG', day: 20, dep: '07:00', arrDay: 20, arr: '11:30', cabins: [economy()], pastDaysAgo: 10 },
  F7: { airline: 'AL1', number: 'NL701', from: 'LHR', to: 'JFK', day: 10, dep: '11:00', arrDay: 10, arr: '14:05', cabins: [economy(), business()] },
  F8: { airline: 'AL2', number: 'DW801', from: 'DXB', to: 'CAI', day: 6, dep: '12:00', arrDay: 6, arr: '14:30', cabins: [economy()] },
  F9: { airline: 'AL4', number: 'SK901', from: 'CAI', to: 'RUH', day: 7, dep: '16:00', arrDay: 7, arr: '18:20', cabins: [economy()] },
  F10: { airline: 'AL2', number: 'DW100', from: 'DXB', to: 'CAI', day: 5, dep: '09:00', arrDay: 5, arr: '11:30', cabins: [economy()] },
  F11: { airline: 'AL2', number: 'DW101', from: 'CAI', to: 'DXB', day: 8, dep: '16:00', arrDay: 8, arr: '20:30', cabins: [economy()] },
};

/** A route and date with no flights at all (EMPTY). */
const EMPTY_SEARCH = { from: 'JFK', to: 'RUH', day: 5 };

const HOTELS = {
  H1: {
    name: 'Nile Palace Hotel', address: '1113 Corniche El Nil, Downtown', cityId: 'cairo', countryCode: 'EG', starClass: 5,
    description: 'Riverside hotel in central Cairo, ten minutes from the Egyptian Museum.',
    amenities: ['WiFi', 'Pool', 'Spa', 'Gym', 'Airport Shuttle', 'Restaurant'],
    photos: ['hotel-lobby.jpg', 'hotel-room.jpg', 'hotel-pool.jpg'],
    checkIn: '14:00', checkOut: '12:00', tiers: TIERS,
  },
  H2: {
    name: 'Garden City Inn', address: '8 Ahmed Pasha Street, Garden City', cityId: 'cairo', countryCode: 'EG', starClass: 3,
    description: 'A small guesthouse in quiet Garden City.', amenities: ['WiFi', 'Breakfast'], photos: [],
    checkIn: '14:00', checkOut: '12:00', tiers: TIERS,
  },
  H4: {
    name: 'Luxor Riverside Lodge', address: 'Khaled Ibn El Walid Street, East Bank', cityId: 'luxor', countryCode: 'EG', starClass: 4,
    description: 'On the East Bank, a short walk from Luxor Temple.', amenities: ['WiFi', 'Pool', 'Nile View'], photos: [],
    checkIn: '14:00', checkOut: '12:00', tiers: TIERS,
  },
};

/** Rooms: bookable D+1 to D+30 unless stated. */
const ROOMS = {
  R1: { hotel: 'H1', number: '101', type: 'Double', beds: 1, occupancy: 2, price: 1000 },
  R2: { hotel: 'H1', number: '102', type: 'Double', beds: 1, occupancy: 2, price: 1500 },
  R3: { hotel: 'H1', number: '103', type: 'Twin', beds: 2, occupancy: 2, price: 1200 },
  R4: { hotel: 'H1', number: '104', type: 'Double', beds: 1, occupancy: 2, price: 1100 },
  R5: { hotel: 'H1', number: '105', type: 'Double', beds: 1, occupancy: 2, price: 1300, blocked: [5, 8] },
  R6: { hotel: 'H1', number: '106', type: 'Suite', beds: 1, occupancy: 2, price: 2000 },
  R7: { hotel: 'H1', number: '107', type: 'Suite', beds: 1, occupancy: 2, price: 2000 },
  R8: { hotel: 'H1', number: '108', type: 'Single', beds: 1, occupancy: 2, price: 900 },
  H2A: { hotel: 'H2', number: '201', type: 'Double', beds: 1, occupancy: 2, price: 800 },
  H2B: { hotel: 'H2', number: '202', type: 'Twin', beds: 2, occupancy: 2, price: 800 },
  H4A: { hotel: 'H4', number: 'L1', type: 'Double', beds: 1, occupancy: 2, price: 700 },
  H4B: { hotel: 'H4', number: 'L2', type: 'Family', beds: 2, occupancy: 4, price: 950 },
};

module.exports = {
  DOMAIN, TRAVELERS, MODERATORS, LIVE, AIRLINES, TIERS, FLIGHTS, EMPTY_SEARCH, HOTELS, ROOMS,
};
