import { BadRequestException } from '@nestjs/common';

import { FlightsService } from '../flights/flights.service';
import { FlightSearchAdapter } from './flight-search.adapter';
import type { ItineraryFlightSearchRequest } from './flight-search.port';

/**
 * The adapter between ITN-26 and the flights module's search (FLT-11/12).
 * FlightsService is faked: this checks what is sent to it and that its own
 * DTO rules are applied, not how flights are found.
 */
describe('FlightSearchAdapter (ITN-26 -> FLT-11/FLT-12)', () => {
  const flights = { search: jest.fn() };
  const adapter = new FlightSearchAdapter(flights as unknown as FlightsService);

  const request = (
    overrides: Partial<ItineraryFlightSearchRequest> = {},
  ): ItineraryFlightSearchRequest => ({
    originAirport: 'LHR',
    destinationAirports: ['CAI'],
    departureDate: '2027-03-01',
    returnDate: '2027-03-05',
    passengers: { adults: 2, children: 1, infants: 1 },
    cabin: 'Business',
    page: 2,
    returnPage: 3,
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    flights.search.mockImplementation((q: { arrivalAirport: string }) =>
      Promise.resolve({ tripType: 'x', for: q.arrivalAirport }),
    );
  });

  const sentQuery = (call = 0) =>
    (flights.search.mock.calls[call] as [Record<string, unknown>])[0];

  it("maps the request onto the flight search's own query, field by field", async () => {
    await adapter.search(request());

    expect(sentQuery()).toBeInstanceOf(Object);
    expect({ ...sentQuery() }).toEqual({
      departureAirport: 'LHR',
      arrivalAirport: 'CAI',
      departureDate: '2027-03-01',
      returnDate: '2027-03-05',
      adults: 2,
      children: 1,
      infants: 1,
      cabinClass: 'Business',
      page: 2,
      returnPage: 3,
    });
  });

  it('one-way and no cabin: those fields are not set', async () => {
    await adapter.search(request({ returnDate: null, cabin: null }));

    // The flight search treats `undefined` as "not given"
    // (query.returnDate === undefined -> one-way).
    expect(sentQuery().returnDate).toBeUndefined();
    expect(sentQuery().cabinClass).toBeUndefined();
  });

  it('calls the search once per destination airport and returns each result', async () => {
    const result = await adapter.search(
      request({ destinationAirports: ['CAI', 'SPX'] }),
    );

    expect(flights.search).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      results: [
        { arrivalAirport: 'CAI', search: { tripType: 'x', for: 'CAI' } },
        { arrivalAirport: 'SPX', search: { tripType: 'x', for: 'SPX' } },
      ],
    });
  });

  it("applies the flight search's own DTO rules before searching", async () => {
    await expect(
      adapter.search(request({ originAirport: 'L1R' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(flights.search).not.toHaveBeenCalled();
  });

  it("passes the flight search's own errors through unchanged", async () => {
    flights.search.mockRejectedValue(
      new BadRequestException('Each booking needs at least one adult'),
    );
    await expect(adapter.search(request())).rejects.toThrow(
      'Each booking needs at least one adult',
    );
  });
});
