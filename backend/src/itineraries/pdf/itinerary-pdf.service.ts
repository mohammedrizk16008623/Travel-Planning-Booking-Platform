import { Injectable } from '@nestjs/common';

import { AuthenticatedUser } from '../auth/authenticated-user';
import { ItinerariesService } from '../itineraries.service';
import { ReferenceDataService } from '../reference-data.service';
import { buildPdfContent } from './itinerary-pdf-content';
import { renderPdf } from './render-pdf';

/** "Egypt trip / 2027!" -> "Egypt trip 2027.pdf" (safe for an HTTP header). */
export function pdfFileName(title: string): string {
  const safe = title
    .replace(/[^A-Za-z0-9 _-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
  return `${safe || 'itinerary'}.pdf`;
}

/**
 * ITN-28: export one of MY itineraries as a PDF (owner only, like the other
 * private itinerary routes; someone else's itinerary is 404).
 */
@Injectable()
export class ItineraryPdfService {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
  ) {}

  async exportPdf(
    user: AuthenticatedUser,
    itineraryId: string,
  ): Promise<{ fileName: string; pdf: Buffer }> {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    // The same data as GET /api/itineraries/:id (days, activities, budget).
    const detail = await this.itinerariesService.buildDetail(itinerary);

    const cityIds = detail.days.flatMap((day) => [
      day.cityId,
      ...day.transportCosts.flatMap((cost) => [cost.fromCityId, cost.toCityId]),
    ]);
    const names = await this.referenceData.namesFor(cityIds, detail.countries);

    const pdf = await renderPdf(buildPdfContent(detail, names), detail.title);
    return { fileName: pdfFileName(detail.title), pdf };
  }
}
