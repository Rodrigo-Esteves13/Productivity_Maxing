import { useContext } from 'react';
import { StudyClockContext } from './study-session-context';

// Seconds of the active session. Changes every second: use only in small
// components that show the time, never in a large card or in a list.
export function useStudyClock() {
  return useContext(StudyClockContext);
}
