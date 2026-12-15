import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Airline } from '../airlines/schemas/airline.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { User } from '../users/schemas/user.schema';

type Id = { toString(): string } | null | undefined;

export interface PersonName {
  name: string;
  email: string;
}

/**
 * Names for the ids in the admin lists (ACC-17, GEN-07, GEN-10), read in one
 * query per collection for the rows of the current page.
 */
@Injectable()
export class AdminNamesService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<Hotel>,
    @InjectModel(Airline.name) private readonly airlineModel: Model<Airline>,
  ) {}

  async people(ids: Id[]): Promise<Map<string, PersonName>> {
    const users = await this.userModel
      .find({ _id: { $in: unique(ids) } })
      .select('name email')
      .lean()
      .exec();
    return new Map(
      users.map((user) => [
        user._id.toString(),
        { name: user.name, email: user.email },
      ]),
    );
  }

  async hotels(ids: Id[]): Promise<Map<string, string>> {
    const hotels = await this.hotelModel
      .find({ _id: { $in: unique(ids) } })
      .select('name')
      .lean()
      .exec();
    return new Map(hotels.map((hotel) => [hotel._id.toString(), hotel.name]));
  }

  async airlines(ids: Id[]): Promise<Map<string, string>> {
    const airlines = await this.airlineModel
      .find({ _id: { $in: unique(ids) } })
      .select('name')
      .lean()
      .exec();
    return new Map(
      airlines.map((airline) => [airline._id.toString(), airline.name]),
    );
  }
}

function unique(ids: Id[]): string[] {
  return [
    ...new Set(
      ids.flatMap((id) => (id && isValidObjectId(id) ? [id.toString()] : [])),
    ),
  ];
}
