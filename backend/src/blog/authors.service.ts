import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { toItinerarySummary } from '../itineraries/itinerary-view';
import type { ItinerarySource } from '../itineraries/itinerary-view';
import {
  Itinerary,
  ItineraryVisibility,
} from '../itineraries/schemas/itinerary.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { PAGE_SIZE, toPage } from './common/validation';
import { AuthorQueryDto, PostSort } from './dto/query.dto';
import { PostsService } from './posts.service';

interface AuthorRecord {
  _id: Types.ObjectId;
  name: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
}

/**
 * BLG-12: the public author page: name, join date, published posts and
 * public itineraries (ITN-20). Guests allowed.
 */
@Injectable()
export class AuthorsService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    private readonly posts: PostsService,
  ) {}

  async getAuthorPage(authorId: string, query: AuthorQueryDto) {
    const author = await this.userModel
      .findById(authorId)
      .select('name role status createdAt')
      .lean<AuthorRecord>()
      .exec();

    // Only registered users write posts. A deactivated account's content is
    // hidden (ACC-12); a suspended one's stays visible (ACC-16).
    if (
      !author ||
      author.role !== UserRole.USER ||
      author.status === UserStatus.DEACTIVATED
    ) {
      throw new NotFoundException('Author not found');
    }

    const ownerId = new Types.ObjectId(authorId);
    const itineraryFilter = {
      ownerId,
      visibility: ItineraryVisibility.PUBLIC,
      isHidden: false,
    };
    const itinerariesPage = query.itinerariesPage ?? 1;

    const [posts, itineraries, itineraryTotal] = await Promise.all([
      this.posts.listPublic({
        match: { authorId: ownerId },
        sort: PostSort.NEWEST,
        page: query.postsPage ?? 1,
      }),
      this.itineraryModel
        .find(itineraryFilter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((itinerariesPage - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean<ItinerarySource[]>()
        .exec(),
      this.itineraryModel.countDocuments(itineraryFilter).exec(),
    ]);

    return {
      id: author._id.toString(),
      name: author.name,
      joinedAt: author.createdAt,
      posts,
      publicItineraries: toPage(
        itineraries.map((itinerary) => toItinerarySummary(itinerary)),
        itinerariesPage,
        itineraryTotal,
      ),
    };
  }
}
