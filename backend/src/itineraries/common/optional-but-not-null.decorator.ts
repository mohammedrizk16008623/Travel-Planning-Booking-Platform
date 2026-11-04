import { ValidateIf, ValidationOptions } from 'class-validator';

/**
 * Marks a field as optional: it may be omitted, but if it is sent it must be
 * valid, and `null` is NOT treated as "omitted".
 *
 * Use this instead of class-validator's `@IsOptional()` in this module.
 * `@IsOptional()` skips validation for both `undefined` and `null`, which lets
 * `{"field": null}` bypass every rule and reach the database.
 * The rule is enforced by dto-null-safety.spec.ts.
 */
export function OptionalButNotNull(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateIf(
    (_object: object, value: unknown) => value !== undefined,
    validationOptions,
  );
}
