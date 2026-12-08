import { IsOptional, Matches } from 'class-validator';

export class ListCitiesQueryDto {
  @IsOptional()
  @Matches(/^[A-Za-z]{2}$/, { message: 'country must be a 2-letter code' })
  country?: string;
}
