import { currencyDecimals } from '../exchange-rates/money';
import { toItineraryDetail } from '../itinerary-view';

/**
 * ITN-28: WHAT goes into the itinerary PDF, as a plain list of lines.
 *
 * Kept separate from drawing the PDF so it is easy to test ("day 3 is dated
 * 3 Mar and lists the museum at 14:30") without reading PDF bytes.
 * Only the itinerary's own content is included: no images and no converted
 * totals (amounts are shown in the currency they were entered in).
 */

export type PdfLine =
  | { kind: 'title'; text: string }
  | { kind: 'subtitle'; text: string }
  | { kind: 'day'; text: string }
  | { kind: 'section'; text: string }
  | { kind: 'item'; text: string }
  | { kind: 'note'; text: string };

type ItineraryDetail = ReturnType<typeof toItineraryDetail>;

export interface PlaceNames {
  cities: Map<string, string>;
  countries: Map<string, string>;
}

const CATEGORY_LABELS: Record<string, string> = {
  food: 'Food',
  accommodation: 'Accommodation',
  in_city_transport: 'In-city transport',
  activities: 'Activities',
};

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** '2027-03-01' -> 'Mon, 1 Mar 2027' */
export function formatDay(isoDate: string): string {
  return dateFormat.format(new Date(`${isoDate}T00:00:00.000Z`));
}

/**
 * Shows an amount exactly as it was entered (at most 2 decimals), padded to
 * the currency's usual decimals: 250 EGP -> "250.00 EGP", 1500 JPY ->
 * "1500 JPY", 12.5 JPY -> "12.5 JPY" (not rounded to 13: these are the
 * original amounts, not converted totals).
 */
export function formatMoney(amount: number, currency: string): string {
  const hundredths = Math.round(amount * 100);
  const enteredDecimals =
    hundredths % 100 === 0 ? 0 : hundredths % 10 === 0 ? 1 : 2;
  const decimals = Math.max(currencyDecimals(currency), enteredDecimals);
  return `${amount.toFixed(decimals)} ${currency}`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function buildPdfContent(
  detail: ItineraryDetail,
  names: PlaceNames,
): PdfLine[] {
  const city = (id: string) => names.cities.get(id) ?? id;
  const country = (code: string) => names.countries.get(code) ?? code;

  const dayCount = detail.dayCount;
  const dates =
    detail.endDate === null
      ? `Starts ${formatDay(detail.startDate)}`
      : `${formatDay(detail.startDate)} - ${formatDay(detail.endDate)}`;

  const lines: PdfLine[] = [
    { kind: 'title', text: detail.title },
    {
      kind: 'subtitle',
      text: `${detail.countries.map(country).join(', ')} | ${dates} | ${dayCount} ${dayCount === 1 ? 'day' : 'days'}`,
    },
  ];
  if (detail.clonedFrom) {
    // ITN-21: a clone credits the original author.
    lines.push({
      kind: 'subtitle',
      text: `Cloned from ${detail.clonedFrom.authorName}'s itinerary`,
    });
  }
  if (detail.days.length === 0) {
    lines.push({ kind: 'note', text: 'No days planned yet.' });
  }

  for (const day of detail.days) {
    lines.push({
      kind: 'day',
      text: `Day ${day.dayNumber} | ${formatDay(day.date)} | ${city(day.cityId)}`,
    });
    if (day.notes) {
      lines.push({ kind: 'note', text: `Notes: ${day.notes}` });
    }

    if (day.activities.length > 0) {
      lines.push({ kind: 'section', text: 'Activities' });
      for (const activity of day.activities) {
        const parts = [activity.time, activity.name].filter(Boolean).join('  ');
        const cost = activity.cost
          ? ` - ${formatMoney(activity.cost.amount, activity.cost.currency)}`
          : '';
        lines.push({ kind: 'item', text: `${parts}${cost}` });
        if (activity.description) {
          lines.push({ kind: 'note', text: activity.description });
        }
      }
    }

    if (day.budgetEntries.length > 0) {
      lines.push({ kind: 'section', text: 'Budget' });
      for (const entry of day.budgetEntries) {
        const label = CATEGORY_LABELS[entry.category] ?? entry.category;
        const note = entry.note ? ` (${entry.note})` : '';
        lines.push({
          kind: 'item',
          text: `${label}: ${formatMoney(entry.amount, entry.currency)}${note}`,
        });
      }
    }

    if (day.transportCosts.length > 0) {
      lines.push({ kind: 'section', text: 'Transport' });
      for (const cost of day.transportCosts) {
        const note = cost.note ? ` (${cost.note})` : '';
        lines.push({
          kind: 'item',
          text: `${capitalise(cost.mode)} ${city(cost.fromCityId)} -> ${city(cost.toCityId)}: ${formatMoney(cost.amount, cost.currency)}${note}`,
        });
      }
    }
  }
  return lines;
}
