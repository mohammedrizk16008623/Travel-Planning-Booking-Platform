import { Matches } from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';

export class ListCitiesQueryDto {
  @OptionalButNotNull()
  @Matches(/^[A-Za-z]{2}$/, { message: 'country must be a 2-letter code' })
  country?: string;
}
