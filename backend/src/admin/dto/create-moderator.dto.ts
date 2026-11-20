import {
  IsEmail,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { UserRole } from '../../users/schemas/user.schema';

export class CreateModeratorDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsEmail()
  email!: string;

  @IsEnum([UserRole.HOTEL_MODERATOR, UserRole.AIRLINE_MODERATOR])
  role!: UserRole.HOTEL_MODERATOR | UserRole.AIRLINE_MODERATOR;

  @IsMongoId()
  providerId!: string;
}
