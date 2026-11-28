import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isRealDateKey } from '../date-key.util';

// Valid calendar date "YYYY-MM-DD" (the regex alone let through
// 2026-13-01 and 2026-02-31).
export function IsRealDateKey(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isRealDateKey',
      target: target.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be a real date, YYYY-MM-DD.`,
        ...options,
      },
      validator: { validate: isRealDateKey },
    });
  };
}
