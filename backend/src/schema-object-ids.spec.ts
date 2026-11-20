import { Schema } from 'mongoose';

import { AuditLogSchema } from './admin/schemas/audit-log.schema';
import { ContentReportSchema } from './admin/schemas/content-report.schema';
import { AirlineSchema } from './airlines/schemas/airline.schema';
import { PostCommentSchema } from './blog/schemas/post-comment.schema';
import { PostLikeSchema } from './blog/schemas/post-like.schema';
import { PostSchema } from './blog/schemas/post.schema';
import { FlightBookingSchema } from './flight-bookings/schemas/flight-booking.schema';
import { FlightSchema } from './flights/schemas/flight.schema';
import { HotelBookingSchema } from './hotel-bookings/schemas/hotel-booking.schema';
import { ReviewSchema } from './hotel-bookings/schemas/review.schema';
import { HotelSchema } from './hotels/schemas/hotel.schema';
import { RoomAvailabilitySchema } from './hotels/schemas/room-availability.schema';
import { RoomSchema } from './hotels/schemas/room.schema';
import { ActivitySchema } from './itineraries/schemas/activity.schema';
import { BudgetEntrySchema } from './itineraries/schemas/budget-entry.schema';
import { ItineraryBookingSchema } from './itineraries/schemas/itinerary-booking.schema';
import { ItinerarySchema } from './itineraries/schemas/itinerary.schema';
import { TransportCostSchema } from './itineraries/schemas/transport-cost.schema';
import { NotificationSchema } from './notifications/schemas/notification.schema';
import { PaymentSchema } from './payments/schemas/payment.schema';
import { UserSchema } from './users/schemas/user.schema';

/**
 * Guard against a silent bug: with @nestjs/mongoose 12, `@Prop({ type:
 * Types.ObjectId })` does NOT make an ObjectId field. It makes an untyped
 * (Mixed) one, so a string id is saved as a string and a later lookup by
 * ObjectId never finds it. Use `type: SchemaTypes.ObjectId`.
 *
 * Every field that references another document (`ref`) must therefore be a
 * real ObjectId field, also inside arrays and nested schemas.
 */
const SCHEMAS: Record<string, Schema> = {
  AuditLog: AuditLogSchema,
  ContentReport: ContentReportSchema,
  Airline: AirlineSchema,
  PostComment: PostCommentSchema,
  PostLike: PostLikeSchema,
  Post: PostSchema,
  FlightBooking: FlightBookingSchema,
  Flight: FlightSchema,
  HotelBooking: HotelBookingSchema,
  Review: ReviewSchema,
  Hotel: HotelSchema,
  RoomAvailability: RoomAvailabilitySchema,
  Room: RoomSchema,
  Activity: ActivitySchema,
  BudgetEntry: BudgetEntrySchema,
  ItineraryBooking: ItineraryBookingSchema,
  Itinerary: ItinerarySchema,
  TransportCost: TransportCostSchema,
  Notification: NotificationSchema,
  Payment: PaymentSchema,
  User: UserSchema,
};

interface Field {
  path: string;
  instance: string;
  ref?: unknown;
}

/** Every field, with nested schemas and array elements flattened. */
function fields(schema: Schema, prefix = ''): Field[] {
  const out: Field[] = [];
  schema.eachPath((path, type) => {
    const name = `${prefix}${path}`;
    const options = type.options as { ref?: unknown; type?: unknown };
    const nested = (type as unknown as { schema?: Schema }).schema;
    if (nested) {
      out.push(...fields(nested, `${name}.`));
      return;
    }
    const element = (
      type as unknown as {
        embeddedSchemaType?: { instance: string; options: { ref?: unknown } };
      }
    ).embeddedSchemaType;
    if (type.instance === 'Array' && element) {
      out.push({
        path: `${name}[]`,
        instance: element.instance,
        ref: element.options?.ref ?? options.ref,
      });
      return;
    }
    out.push({ path: name, instance: type.instance, ref: options.ref });
  });
  return out;
}

describe('ObjectId fields in every schema', () => {
  it.each(Object.entries(SCHEMAS))(
    '%s: every field with a ref is a real ObjectId field',
    (_name, schema) => {
      const wrong = fields(schema)
        .filter((f) => f.ref !== undefined && f.instance !== 'ObjectId')
        .map((f) => `${f.path} is ${f.instance}`);
      expect(wrong).toEqual([]);
    },
  );

  it('id fields are not untyped (Mixed)', () => {
    const wrong = Object.entries(SCHEMAS).flatMap(([name, schema]) =>
      fields(schema)
        .filter(
          (f) => /(^|\.)\w*Ids?(\[\])?$/.test(f.path) && f.instance === 'Mixed',
        )
        .map((f) => `${name}.${f.path}`),
    );
    expect(wrong).toEqual([]);
  });
});
