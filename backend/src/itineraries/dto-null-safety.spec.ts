import { plainToInstance } from 'class-transformer';
import { getMetadataStorage, validate } from 'class-validator';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { getClearableFields } from './common/clearable-with-null.decorator';

/**
 * Safety net for every DTO in the itineraries module, including ones added
 * later. It finds the DTO files itself, so a new DTO is covered without
 * anyone remembering to write a null test for it.
 *
 * 1. Sending `null` for ANY validated field must produce a validation error
 *    (never silently pass through to the service / database) -- except for
 *    fields explicitly marked @ClearableWithNull(), where null deliberately
 *    means "remove this value". For those, null must be accepted, and only
 *    those (the list is checked, so a new exception cannot slip in unseen).
 * 2. `@IsOptional()` must not be used in this module, because it lets
 *    `null` skip validation. Use OptionalButNotNull instead.
 */

type DtoClass = new () => object;

const moduleRoot = __dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map((file) => join(dir, file));
}

const dtoFiles = sourceFiles(moduleRoot).filter((file) =>
  file.endsWith('.dto.ts'),
);

/** Every exported class in the DTO files that has validation rules. */
function discoverDtoClasses(): [string, DtoClass][] {
  const storage = getMetadataStorage();
  const classes: [string, DtoClass][] = [];
  for (const file of dtoFiles) {
    const exported = jest.requireActual<Record<string, unknown>>(file);
    for (const [name, value] of Object.entries(exported)) {
      if (typeof value !== 'function') continue;
      const dto = value as DtoClass;
      if (storage.getTargetValidationMetadatas(dto, '', true, false).length) {
        classes.push([name, dto]);
      }
    }
  }
  return classes;
}

function validatedProperties(dto: DtoClass): string[] {
  const metadata = getMetadataStorage().getTargetValidationMetadatas(
    dto,
    '',
    true,
    false,
  );
  return [...new Set(metadata.map((m) => m.propertyName))];
}

const dtoClasses = discoverDtoClasses();

const cases = dtoClasses.flatMap(([name, dto]) =>
  validatedProperties(dto)
    .filter((property) => !getClearableFields(dto).includes(property))
    .map((property) => ({ name, dto, property })),
);

const clearableCases = dtoClasses.flatMap(([name, dto]) =>
  getClearableFields(dto).map((property) => ({ name, dto, property })),
);

describe('DTO null safety (itineraries module)', () => {
  it('discovers the DTOs (guards against silently testing nothing)', () => {
    expect(dtoClasses.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'CreateItineraryDto',
        'UpdateItineraryDto',
        'ListItinerariesQueryDto',
        'AddDayDto',
        'UpdateDayDto',
        'ReorderDayDto',
        'CreateActivityDto',
        'UpdateActivityDto',
        'ActivityCostDto',
        'CreateBudgetEntryDto',
        'UpdateBudgetEntryDto',
        'CreateTransportCostDto',
        'UpdateTransportCostDto',
        'BudgetSummaryQueryDto',
        'PublicSearchQueryDto',
        'ItineraryHotelsQueryDto',
        'ItineraryFlightsQueryDto',
      ]),
    );
  });

  it('lists exactly the fields where null is deliberately allowed', () => {
    // Changing this list is a conscious decision: the service must turn null
    // into a cleared value, and a test must cover it.
    expect(
      clearableCases.map(({ name, property }) => `${name}.${property}`),
    ).toEqual(['UpdateActivityDto.time', 'UpdateActivityDto.cost']);
  });

  it.each(clearableCases)(
    '$name: $property accepts null (deliberately clearable)',
    async ({ dto, property }) => {
      const instance = plainToInstance(dto, { [property]: null });
      const errors = await validate(instance);

      expect(errors.map((error) => error.property)).not.toContain(property);
    },
  );

  it.each(cases)(
    '$name: $property rejects an explicit null',
    async ({ dto, property }) => {
      const instance = plainToInstance(dto, { [property]: null });
      const errors = await validate(instance);

      expect(errors.map((error) => error.property)).toContain(property);
    },
  );

  it('does not use @IsOptional() anywhere in the module', () => {
    // Comments are stripped so documentation that mentions it is allowed.
    const codeOnly = (file: string) =>
      readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

    const offenders = sourceFiles(moduleRoot)
      .filter((file) => /\bIsOptional\b/.test(codeOnly(file)))
      .map((file) => relative(moduleRoot, file));

    expect(offenders).toEqual([]);
  });
});
