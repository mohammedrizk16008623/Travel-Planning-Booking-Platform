import { UserRole } from '../../users/schemas/user.schema';

/** The user attached to the request by ItineraryJwtAuthGuard. */
export interface AuthenticatedUser {
  userId: string;
  name: string;
  role: UserRole;
}
