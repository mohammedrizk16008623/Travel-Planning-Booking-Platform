import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsMongoId, IsOptional, Matches } from 'class-validator';

export type PolicyBookingType = 'hotel' | 'flight';
export const POLICY_BOOKING_TYPES: readonly PolicyBookingType[] = [
  'hotel',
  'flight',
];

const POLICY_VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** PAY-02: /api/bookings/:type/:id */
export class BookingPoliciesParams {
  @ApiProperty({ enum: POLICY_BOOKING_TYPES, description: 'hotel or flight' })
  @IsIn(POLICY_BOOKING_TYPES)
  type!: PolicyBookingType;

  @ApiProperty({ description: 'Id of my hotel or flight booking' })
  @IsMongoId()
  id!: string;
}

/** PAY-02: body of POST accept-policies (may be empty). */
export class AcceptPoliciesDto {
  @ApiPropertyOptional({
    description:
      'Hotels only: the policyVersion returned by GET policies. When sent, the policies are accepted only if the hotel has not changed them since.',
    example: '2026-11-20T10:00:00.000Z',
  })
  @IsOptional()
  @Matches(POLICY_VERSION, {
    message: 'policyVersion must be the policyVersion from GET policies',
  })
  policyVersion?: string;
}

export class HotelCancellationTierView {
  @ApiProperty({ example: 7 })
  daysBeforeCheckIn!: number;

  @ApiProperty({ example: 100 })
  refundPercentage!: number;
}

export class HotelPolicyView {
  @ApiProperty({ example: '14:00' })
  checkInTime!: string;

  @ApiProperty({ example: '11:00' })
  checkOutTime!: string;

  @ApiProperty({ type: [HotelCancellationTierView] })
  cancellationTiers!: HotelCancellationTierView[];
}

export class FlightBaggageView {
  @ApiProperty({ example: 1 })
  includedBags!: number;

  @ApiProperty({ example: 23 })
  maxKgPerBag!: number;

  @ApiProperty({ example: 50 })
  extraBagPrice!: number;

  @ApiProperty({ example: 2 })
  maxExtraBags!: number;
}

export class FlightCancellationTierView {
  @ApiProperty({ example: 48 })
  hoursBeforeDeparture!: number;

  @ApiProperty({ example: 80 })
  refundPercentage!: number;
}

export class FlightSegmentPolicyView {
  @ApiProperty({ example: 'EA101' })
  flightNumber!: string;

  @ApiProperty({ example: 'Example Air' })
  airlineName!: string;

  @ApiProperty({ type: FlightBaggageView })
  baggage!: FlightBaggageView;

  @ApiProperty({ type: [FlightCancellationTierView] })
  cancellationTiers!: FlightCancellationTierView[];
}

export class BookingPoliciesView {
  @ApiProperty({ enum: POLICY_BOOKING_TYPES })
  bookingType!: PolicyBookingType;

  @ApiProperty()
  bookingId!: string;

  @ApiProperty({ example: 'Pending Payment' })
  status!: string;

  @ApiProperty({ type: Date, nullable: true })
  holdExpiresAt!: Date | null;

  @ApiPropertyOptional({
    type: HotelPolicyView,
    description: 'Hotel bookings: the hotel policy in force now',
  })
  hotelPolicy?: HotelPolicyView;

  @ApiPropertyOptional({
    type: [FlightSegmentPolicyView],
    description:
      'Flight bookings: the baggage and cancellation policy of each flight, fixed when the seats were held',
  })
  flightPolicies?: FlightSegmentPolicyView[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Hotels: when the hotel last changed its policy (send it back to accept this version). Null for flights.',
  })
  policyVersion!: string | null;

  @ApiProperty({
    description:
      'True when the policies shown were accepted, so the booking can be paid',
  })
  accepted!: boolean;

  @ApiProperty({ type: Date, nullable: true })
  acceptedAt!: Date | null;

  @ApiProperty({ description: 'Policies can be accepted now' })
  canAccept!: boolean;
}
