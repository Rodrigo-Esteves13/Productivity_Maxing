// Scale from 1 to 5 (session focus, interest per course).
export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const RATING_VALUES = Array.from(
  { length: RATING_MAX - RATING_MIN + 1 },
  (_, i) => RATING_MIN + i,
);
