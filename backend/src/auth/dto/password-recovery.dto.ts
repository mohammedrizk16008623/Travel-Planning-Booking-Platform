import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

/** ACC-07: request a password reset email. */
export class ForgotPasswordDto {
  @ApiProperty({ example: 'traveller@example.com' })
  @IsEmail()
  email!: string;
}

/** ACC-07: choose a new password with the code from the email. */
export class ResetPasswordDto {
  @ApiProperty({
    description: 'The 64-character reset code sent by email',
    minLength: 64,
    maxLength: 64,
  })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/, { message: 'Reset code is invalid' })
  token!: string;

  @ApiProperty({
    description: 'At least 8 characters with a letter and a number',
    minLength: 8,
    example: 'NewPassword123',
  })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must contain at least one letter and one number',
  })
  newPassword!: string;
}
