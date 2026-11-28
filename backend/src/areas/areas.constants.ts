/** Maximum private Areas per user (stops abuse/row spam). */
export const MAX_PRIVATE_AREAS_PER_USER = 50;
/** Maximum pending proposals at the same time per user. */
export const MAX_PENDING_PROPOSALS_PER_USER = 5;
/** Code of the 409 when deleting an Area that still has data (see remove()). */
export const AREA_IN_USE_CODE = 'AREA_IN_USE';

/** Maximum credits of a course (ECTS or equivalent). */
export const MAX_AREA_CREDITS = 100;

/** Value of `periodId` that turns off the usedInPeriod annotation. */
export const ALL_PERIODS_QUERY_VALUE = 'all';

// Request limits per minute (per write route).
export const AREA_CREATE_PER_MINUTE = 20;
export const AREA_VISIBILITY_ALL_PER_MINUTE = 20;
export const AREA_VISIBILITY_ONE_PER_MINUTE = 60;
export const AREA_EDIT_PER_MINUTE = 30;
export const AREA_PROPOSAL_PER_MINUTE = 10;
