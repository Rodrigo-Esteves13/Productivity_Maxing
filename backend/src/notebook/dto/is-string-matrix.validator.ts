import { registerDecorator, type ValidationOptions } from 'class-validator';

interface StringMatrixLimits {
  maxRows: number;
  maxCols: number;
  maxCellLength: number;
}

// Validates a text matrix (string[][]), the real format in which the frontend
// sends the rows of a notebook table. class-validator does not validate
// arrays inside arrays with `each`, so the check is done here,
// with explicit limits so the JSONB does not grow unchecked.
export function isStringMatrix(
  value: unknown,
  limits: StringMatrixLimits,
): boolean {
  if (!Array.isArray(value) || value.length > limits.maxRows) return false;
  return value.every(
    (row: unknown) =>
      Array.isArray(row) &&
      row.length <= limits.maxCols &&
      row.every(
        (cell: unknown) =>
          typeof cell === 'string' && cell.length <= limits.maxCellLength,
      ),
  );
}

export function IsStringMatrix(
  limits: StringMatrixLimits,
  validationOptions?: ValidationOptions,
) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'isStringMatrix',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be an array of at most ${limits.maxRows} rows, each an array of at most ${limits.maxCols} text cells (max ${limits.maxCellLength} characters each)`,
        ...validationOptions,
      },
      validator: {
        validate: (value: unknown) => isStringMatrix(value, limits),
      },
    });
  };
}
