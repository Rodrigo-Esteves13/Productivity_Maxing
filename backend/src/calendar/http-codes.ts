// The res.status of fetch() is a number: comparing with the Nest HttpStatus
// enum fails lint (no-unsafe-enum-comparison). Plain numeric constants.
export const HTTP_NOT_FOUND = 404;
export const HTTP_GONE = 410;
