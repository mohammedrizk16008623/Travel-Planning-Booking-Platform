import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from '../flight-bookings/current-user-id.decorator';
import { UserRole } from '../users/schemas/user.schema';
import {
  FavouriteParamsDto,
  ListFavouritesQueryDto,
} from './dto/favourite.dto';
import { FavouritesService } from './favourites.service';

@ApiTags('Favourites')
@ApiCookieAuth('access_token')
@ApiUnauthorizedResponse({ description: 'Not logged in' })
@ApiForbiddenResponse({ description: 'Only registered users have favourites' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.USER)
@Controller('api/favourites')
export class FavouritesController {
  constructor(private readonly favourites: FavouritesService) {}

  @Get()
  @ApiOperation({
    summary: 'My favourite hotels and public itineraries (BON-02)',
    description:
      'Optional bonus. Newest first, 10 per page. Items that are no longer available (hotel deactivated, itinerary made private, hidden or deleted) stay listed with available: false.',
  })
  @ApiOkResponse({
    description: 'One page of favourites',
    schema: {
      example: {
        items: [
          {
            type: 'hotel',
            id: '665f1c2e8a1b2c3d4e5f6a7b',
            savedAt: '2026-11-20T10:00:00.000Z',
            available: true,
            hotel: {
              name: 'Nile View',
              cityId: 'cairo',
              countryCode: 'EG',
              starClass: 4,
              averageRating: 4.5,
              photo: null,
            },
          },
        ],
        meta: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
      },
    },
  })
  list(
    @CurrentUserId() userId: string,
    @Query() query: ListFavouritesQueryDto,
  ) {
    return this.favourites.list(userId, query.type, query.page ?? 1);
  }

  @Put(':type/:id')
  @ApiOperation({
    summary: 'Save a hotel or public itinerary to my favourites (BON-02)',
    description:
      'Optional bonus. type is hotel or itinerary. Saving something already saved does nothing. Only active hotels and public itineraries can be saved.',
  })
  @ApiOkResponse({
    description: 'Saved',
    schema: {
      example: { type: 'hotel', id: '665f1c2e8a1b2c3d4e5f6a7b', saved: true },
    },
  })
  @ApiBadRequestResponse({ description: 'Unknown type or malformed id' })
  @ApiNotFoundResponse({
    description: 'No such active hotel or public itinerary',
  })
  save(@CurrentUserId() userId: string, @Param() params: FavouriteParamsDto) {
    return this.favourites.save(userId, params.type, params.id);
  }

  @Delete(':type/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove an item from my favourites (BON-02)' })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiNotFoundResponse({ description: 'Not in my favourites' })
  remove(@CurrentUserId() userId: string, @Param() params: FavouriteParamsDto) {
    return this.favourites.remove(userId, params.type, params.id);
  }
}
