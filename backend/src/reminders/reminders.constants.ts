// Header with the shared secret of the external cron.
export const CRON_SECRET_HEADER = 'x-cron-secret';
// Tight throttle: the cron calls every 15 minutes and a low limit blocks
// attempts to guess CRON_SECRET.
export const CRON_REQUESTS_PER_MINUTE = 5;
