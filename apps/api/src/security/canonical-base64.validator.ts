import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';

/**
 * Accept only canonical padded Base64. Buffer.from alone is intentionally
 * permissive (it silently ignores invalid characters and missing padding).
 */
@ValidatorConstraint({ name: 'isCanonicalBase64', async: false })
export class CanonicalBase64Constraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0) return false;
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return false;
    try {
      const decoded = Buffer.from(value, 'base64');
      return decoded.length > 0 && decoded.toString('base64') === value;
    } catch {
      return false;
    }
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be non-empty canonical Base64.`;
  }
}

export function IsCanonicalBase64(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isCanonicalBase64',
      target: target.constructor,
      propertyName: propertyName.toString(),
      options,
      validator: CanonicalBase64Constraint,
    });
  };
}
