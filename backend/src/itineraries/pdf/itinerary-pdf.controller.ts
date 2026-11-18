import {
  Controller,
  Get,
  Param,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import type { AuthenticatedUser } from '../auth/authenticated-user';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  ACCESS_TOKEN_COOKIE,
  ItineraryJwtAuthGuard,
} from '../auth/jwt-auth.guard';
import { TravelerOnlyGuard } from '../auth/traveler-only.guard';
import { ParseObjectIdPipe } from '../common/parse-object-id.pipe';
import { ItineraryPdfService } from './itinerary-pdf.service';

@ApiTags('Itineraries')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class ItineraryPdfController {
  constructor(private readonly itineraryPdfService: ItineraryPdfService) {}

  @Get(':id/pdf')
  @ApiOperation({
    summary: 'Export my itinerary as a PDF (ITN-28)',
    description:
      'Days with dates and cities, notes, activities, budget entries and transport costs. Amounts are shown in the currency they were entered in.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The PDF file (download)' })
  @ApiNotFoundResponse({ description: 'Itinerary not found / not yours' })
  async exportPdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<StreamableFile> {
    const { fileName, pdf } = await this.itineraryPdfService.exportPdf(
      user,
      id,
    );
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileName}"`,
      length: pdf.length,
    });
  }
}
