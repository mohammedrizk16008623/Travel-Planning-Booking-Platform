/** GEN-01: the backend's notifications/notifications.service.ts views. */
export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  items: AppNotification[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unreadCount: number;
}

/** Where a notification leads: the booking it is about, when it names one. */
export function notificationLink(n: AppNotification): string | null {
  const id = typeof n.data.bookingId === "string" ? n.data.bookingId : null;
  if (!id) return null;
  const kind = typeof n.data.bookingType === "string" ? n.data.bookingType : n.type.startsWith("hotel") ? "hotel" : n.type.startsWith("flight") ? "flight" : null;
  if (kind === "hotel") return `/hotel-bookings/${encodeURIComponent(id)}`;
  if (kind === "flight") return `/flight-bookings/${encodeURIComponent(id)}`;
  return null;
}

/** The topic of a notification, for its small label. */
export function notificationTopic(type: string): string {
  if (type.startsWith("flight")) return "Flight";
  if (type.startsWith("hotel")) return "Stay";
  if (type.includes("refund")) return "Refund";
  if (type.startsWith("blog")) return "Stories";
  if (type.startsWith("account") || type.startsWith("provider")) return "Account";
  return "Update";
}
