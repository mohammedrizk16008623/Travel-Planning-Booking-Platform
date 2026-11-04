import { ValidateIf, ValidationOptions } from 'class-validator';

const CLEARABLE_FIELDS = Symbol('itineraries:clearable-with-null');

/**
 * The deliberate exception to OptionalButNotNull, for update DTOs only.
 *
 * The field may be omitted (no change) or sent as `null`, which means
 * "remove this value" (e.g. clear an activity's time or cost). Any other
 * value is validated normally.
 *
 * The field is also recorded, so dto-null-safety.spec.ts can check that
 * `null` is accepted ONLY for fields explicitly marked like this. The service
 * must turn `null` into a cleared value, and tests must cover that.
 */
export function ClearableWithNull(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  const validateIf = ValidateIf(
    (_object: object, value: unknown) => value !== undefined && value !== null,
    validationOptions,
  );

  return (target: object, propertyKey: string | symbol) => {
    validateIf(target, propertyKey);

    const constructor = target.constructor as unknown as Record<
      symbol,
      string[] | undefined
    >;
    const own = Object.prototype.hasOwnProperty.call(
      constructor,
      CLEARABLE_FIELDS,
    )
      ? (constructor[CLEARABLE_FIELDS] ?? [])
      : [];
    constructor[CLEARABLE_FIELDS] = [...own, String(propertyKey)];
  };
}

/** Fields of a DTO class explicitly marked with @ClearableWithNull(). */
export function getClearableFields(dto: object): string[] {
  const fields = (dto as Record<symbol, string[] | undefined>)[
    CLEARABLE_FIELDS
  ];
  return fields ?? [];
}
