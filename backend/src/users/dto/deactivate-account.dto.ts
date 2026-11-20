import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class DeactivateAccountDto {
  @ApiProperty({
    description: 'Current account password to confirm deactivation',
    example: 'MyPassword123!',
  })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
