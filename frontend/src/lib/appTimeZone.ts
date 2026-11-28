import { APP_TIME_ZONE } from './dateKey';

/**
 * Does the device clock currently show the same time as Lisbon? Medication
 * times (and quiet hours) are stored and fired in Lisbon time; outside that
 * time zone the alert arrives at another local time. Compares the wall
 * time (not the zone name): London or Madeira count as equal.
 */
export function deviceMatchesAppTimeZone(now: Date = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: APP_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return get('hour') === now.getHours() && get('minute') === now.getMinutes();
  } catch {
    return true;
  }
}
