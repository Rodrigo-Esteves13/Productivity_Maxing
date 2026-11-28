// Business limits of programs and periods (per user / program).
export const MAX_PROGRAMS_PER_USER = 20;
export const MAX_PERIODS_PER_PROGRAM = 30;

// Cap of `order` in the program selector (always fits in a Postgres Int).
export const MAX_PROGRAM_ORDER = 10000;
