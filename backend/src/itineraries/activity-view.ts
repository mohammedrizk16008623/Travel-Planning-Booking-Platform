import { Types } from 'mongoose';

import { ActivityCost } from './schemas/activity.schema';

/** URL prefix under which stored activity images are served (GEN-08). */
export const ACTIVITY_IMAGE_ROUTE = 'api/activity-images';

/** Minimal shape needed to build a view (documents and lean objects). */
export interface ActivitySource {
  _id: Types.ObjectId;
  itineraryId: Types.ObjectId;
  dayId: Types.ObjectId;
  name: string;
  description?: string;
  time?: string | null;
  cost?: ActivityCost | null;
  images: {
    _id: Types.ObjectId;
    fileName: string;
    mimeType: string;
    size: number;
  }[];
  createdAt?: Date;
}

export interface ActivityView {
  id: string;
  itineraryId: string;
  dayId: string;
  name: string;
  description: string;
  time: string | null;
  cost: { amount: number; currency: string } | null;
  images: { id: string; url: string; mimeType: string; size: number }[];
}

export function toActivityView(source: ActivitySource): ActivityView {
  return {
    id: source._id.toString(),
    itineraryId: source.itineraryId.toString(),
    dayId: source.dayId.toString(),
    name: source.name,
    description: source.description ?? '',
    time: source.time ?? null,
    cost: source.cost
      ? { amount: source.cost.amount, currency: source.cost.currency }
      : null,
    // Only the file name is stored; the URL is built here, so changing how
    // images are served never requires changing stored data.
    images: source.images.map((image) => ({
      id: image._id.toString(),
      url: `/${ACTIVITY_IMAGE_ROUTE}/${image.fileName}`,
      mimeType: image.mimeType,
      size: image.size,
    })),
  };
}

/** Activities of a day: by time ("HH:mm" sorts correctly as text), untimed last. */
export function sortActivities(activities: ActivitySource[]): ActivitySource[] {
  return [...activities].sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) {
      return a.time < b.time ? -1 : 1;
    }
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0);
  });
}
