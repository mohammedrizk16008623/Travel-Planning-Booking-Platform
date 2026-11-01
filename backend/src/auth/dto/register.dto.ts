import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MinLength,
  Equals,
} from 'class-validator';

export class RegisterDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must contain at least one letter and one number',
  })
  password!: string;

  @IsBoolean()
  @Equals(true, { message: 'You must accept the terms and conditions' })
  termsAccepted!: boolean;

  @IsBoolean()
  @Equals(true, { message: 'You must accept the privacy policy' })
  privacyAccepted!: boolean;
}
