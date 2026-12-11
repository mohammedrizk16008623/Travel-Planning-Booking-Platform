import { SetMetadata } from '@nestjs/common';

export const PASSIVE_SESSION = 'passiveSession';

/**
 * ACC-06: a route the site calls on its own (a background poll), not on the
 * user's behalf. JwtAuthGuard still checks the session but does not count
 * the call as activity, so an idle open tab still expires after 30 minutes.
 */
export const PassiveSession = () => SetMetadata(PASSIVE_SESSION, true);
