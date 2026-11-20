import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Airline } from '../airlines/schemas/airline.schema';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditLogsService } from './audit-logs.service';

export type ProviderType = 'hotel' | 'airline';

interface ProviderFields {
  name: string;
  isActive: boolean;
  moderatorId: Types.ObjectId | null;
}

const LABEL: Record<ProviderType, string> = {
  hotel: 'Hotel',
  airline: 'Airline',
};

/**
 * ACC-15: an admin deactivates and reactivates a hotel or an airline.
 *
 * A deactivated provider's listings are hidden from search and cannot be
 * booked: the hotels, hotel-bookings, flights and flight-bookings modules
 * already check `isActive`. Existing Confirmed bookings stay valid (nothing
 * here touches them). The provider's moderator and the travellers with an
 * upcoming Confirmed booking get an in-app notification (GEN-01), and the
 * action is audit-logged (GEN-07).
 */
@Injectable()
export class ProvidersService {
  private readonly logger = new Logger(ProvidersService.name);

  constructor(
    @InjectModel(Hotel.name) private readonly hotelModel: Model<Hotel>,
    @InjectModel(Airline.name) private readonly airlineModel: Model<Airline>,
    @InjectModel(HotelBooking.name)
    private readonly hotelBookingModel: Model<HotelBooking>,
    @InjectModel(FlightBooking.name)
    private readonly flightBookingModel: Model<FlightBooking>,
    private readonly auditLogs: AuditLogsService,
    private readonly notifications: NotificationsService,
  ) {}

  async setActive(
    type: ProviderType,
    id: string,
    active: boolean,
    adminId: string,
  ) {
    const label = LABEL[type];
    const model = this.modelFor(type);
    const providerId = new Types.ObjectId(id);

    // Atomic: only flips a provider that is in the opposite state, so two
    // admins acting at once cannot both "succeed" and notify twice.
    const provider = await model
      .findOneAndUpdate(
        { _id: providerId, isActive: !active },
        { $set: { isActive: active } },
        { new: true },
      )
      .select('name isActive moderatorId')
      .lean()
      .exec();

    if (!provider) {
      if (!(await model.exists({ _id: providerId }).exec())) {
        throw new NotFoundException(`${label} not found`);
      }
      throw new BadRequestException(
        `${label} is already ${active ? 'active' : 'deactivated'}`,
      );
    }

    await this.auditLogs.recordAction(
      adminId,
      active ? 'PROVIDER_REACTIVATED' : 'PROVIDER_DEACTIVATED',
      label,
      id,
      { name: provider.name },
    );
    await this.notifyAffected(type, providerId, provider, active);

    return {
      message: `${label} ${active ? 'reactivated' : 'deactivated'} successfully`,
      provider: { id, type, name: provider.name, isActive: provider.isActive },
    };
  }

  private modelFor(type: ProviderType): Model<ProviderFields> {
    return type === 'hotel' ? this.hotelModel : this.airlineModel;
  }

  /**
   * GEN-01: the moderator, and every traveller with an upcoming Confirmed
   * booking with this provider. A failed notification is logged and never
   * undoes the status change.
   */
  private async notifyAffected(
    type: ProviderType,
    providerId: Types.ObjectId,
    provider: ProviderFields,
    active: boolean,
  ): Promise<void> {
    const label = LABEL[type];
    const travellers = await this.travellersWithUpcomingBookings(
      type,
      providerId,
    );

    const messages: [string, { title: string; message: string }][] = [];
    if (provider.moderatorId) {
      messages.push([
        provider.moderatorId.toString(),
        active
          ? {
              title: `Your ${label.toLowerCase()} was reactivated`,
              message: `An administrator reactivated ${provider.name}. Its listings can be found and booked again.`,
            }
          : {
              title: `Your ${label.toLowerCase()} was deactivated`,
              message: `An administrator deactivated ${provider.name}. Its listings are hidden from search and cannot be booked. Existing confirmed bookings remain valid.`,
            },
      ]);
    }
    for (const userId of travellers) {
      messages.push([
        userId,
        active
          ? {
              title: `${provider.name} is available again`,
              message: `${provider.name} was reactivated. Your confirmed booking is unchanged.`,
            }
          : {
              title: `${provider.name} is no longer taking bookings`,
              message: `${provider.name} was deactivated. Your confirmed booking remains valid.`,
            },
      ]);
    }

    const results = await Promise.allSettled(
      messages.map(([userId, text]) =>
        this.notifications.notify(userId, {
          type: active ? 'provider_reactivated' : 'provider_deactivated',
          ...text,
          data: { providerType: type, providerId: providerId.toString() },
        }),
      ),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(
          `Provider status notification failed: ${String(result.reason)}`,
        );
      }
    }
  }

  private async travellersWithUpcomingBookings(
    type: ProviderType,
    providerId: Types.ObjectId,
  ): Promise<string[]> {
    const now = new Date();
    const ids: Types.ObjectId[] =
      type === 'hotel'
        ? await this.hotelBookingModel
            .distinct('userId', {
              hotelId: providerId,
              status: HotelBookingStatus.CONFIRMED,
              checkOutDate: { $gt: now },
            })
            .exec()
        : await this.flightBookingModel
            .distinct('userId', {
              'segments.airlineId': providerId,
              status: FlightBookingStatus.CONFIRMED,
              arrivalTime: { $gt: now },
            })
            .exec();
    return ids.map((id) => id.toString());
  }
}
