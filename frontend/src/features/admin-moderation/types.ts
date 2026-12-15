export type ContentType = "post" | "comment" | "review" | "itinerary";
export type ReportStatus = "open" | "dismissed" | "hidden" | "deleted";
export type Resolution = "dismiss" | "hide" | "delete";
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListResult<T> {
  data: T[];
  pagination: PaginationInfo;
}

export interface ContentReport {
  _id: string;
  reporterId: string;
  reporterName: string | null;
  contentType: ContentType;
  contentId: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface AuditLog {
  _id: string;
  adminId: string;
  adminName: string | null;
  targetName: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface ContentImage {
  id: string;
  url: string;
}

interface Amount {
  amount: number;
  currency: string;
}

interface ItineraryDay {
  id: string;
  dayNumber: number;
  date: string;
  cityId: string;
  notes: string;
  activities: {
    id: string;
    name: string;
    description: string;
    time: string | null;
    images: ContentImage[];
    cost: Amount | null;
  }[];
  budgetEntries: (Amount & { id: string; category: string; note: string })[];
  transportCosts: (Amount & {
    id: string;
    mode: string;
    fromCityId: string;
    toCityId: string;
    note: string;
  })[];
}

export interface ModerationContent {
  id: string;
  title?: string;
  body?: string;
  comment?: string | null;
  author?: { id: string | null; name: string };
  authorId?: string;
  postId?: string;
  hotelId?: string;
  rating?: number;
  isHidden: boolean;
  status?: string;
  visibility?: string;
  tags?: string[];
  images?: ContentImage[];
  moderatorReply?: string | null;
  moderatorRepliedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  countries?: string[];
  startDate?: string;
  endDate?: string | null;
  clonedFrom?: { itineraryId: string; authorId: string; authorName: string } | null;
  days?: ItineraryDay[];
}