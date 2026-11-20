import {
  IsEmail,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../users/schemas/user.schema';

/**
 * ACC-13: a hotel or airline moderator account, linked to exactly one hotel
 * or airline, with a temporary password set by the admin. The moderator must
 * replace it at first login (see AuthService.changeTemporaryPassword).
 */
export class CreateModeratorDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsEmail()
  email!: string;

  @IsEnum([UserRole.HOTEL_MODERATOR, UserRole.AIRLINE_MODERATOR])
  role!: UserRole.HOTEL_MODERATOR | UserRole.AIRLINE_MODERATOR;

  /** The hotel id for a hotel moderator, the airline id for an airline moderator. */
  @IsMongoId()
  providerId!: string;

  /** Same rules as every password (ACC-01). */
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must contain at least one letter and one number',
  })
  temporaryPassword!: string;
}
