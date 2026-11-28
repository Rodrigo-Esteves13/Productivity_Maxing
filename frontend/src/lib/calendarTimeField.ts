// Single condition: the time/duration fields of the task form only appear
// with Google Calendar linked and "Add to Google Calendar" checked. Shared
// by OptionalInfoFields and by the class time suggestion, so they do not diverge.
export function isCalendarTimeFieldVisible(calendarConnected: boolean, syncToCalendar: boolean): boolean {
  return calendarConnected && syncToCalendar;
}
