// Requests per minute limits (see perMinute in common/throttle.util.ts).
export const PUSH_SUBSCRIBE_PER_MINUTE = 10;
export const PUSH_TEST_PER_MINUTE = 3;

// a-04: a "focus block ended" push older than this is useless (the user is
// past the block already), so it is neither sent late nor kept by the push
// service for an offline phone. Covers the external cron interval (15 min)
// plus a margin, for a server that slept and was woken by the cron.
export const FOCUS_BLOCK_END_MAX_LATE_MINUTES = 20;

// Same tag as the in-page Focus alert (frontend lib/focusAlerts.ts,
// FOCUS_NOTIFICATION_TAG): the server push and the alert of an open tab
// replace each other in the tray instead of showing twice.
export const FOCUS_NOTIFICATION_TAG = 'pmaxing-focus';
