import { IsNotEmpty, IsString } from 'class-validator';

/** ACC-12: the current password confirms the deactivation. */
export class DeactivateAccountDto {
  @IsString()
  @IsNotEmpty()
  password!: string;
}
