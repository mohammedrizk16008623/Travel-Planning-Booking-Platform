import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../users/schemas/user.schema';

export enum ModeratorRole {
  HOTEL_MODERATOR = UserRole.HOTEL_MODERATOR,
  AIRLINE_MODERATOR = UserRole.AIRLINE_MODERATOR,
}

export class CreateModeratorDto {
  @ApiProperty({ example: 'John Smith' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'john@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: ModeratorRole })
  @IsEnum(ModeratorRole)
  role!: ModeratorRole;

  @ApiProperty({
    example: '507f1f77bcf86cd799439011',
    description: 'MongoDB ID of the assigned hotel or airline',
  })
  @IsMongoId()
  providerId!: string;

  @ApiProperty({
    example: 'TemporaryPass123!',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must contain at least one letter and one number',
  })
  temporaryPassword!: string;
}
