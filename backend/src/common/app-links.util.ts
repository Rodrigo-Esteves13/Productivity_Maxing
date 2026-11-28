// App paths used in push notifications (and in other links generated on the
// server). In a single place so frontend and backend do not diverge.

/** Opens the note in the owner's notebook, with the share panel open. */
export const notebookEntrySharePath = (entryId: string): string =>
  `/notebook?entry=${encodeURIComponent(entryId)}&share=1`;

/** Social on the requests tab (friendship, invites, note reading). */
export const SOCIAL_REQUESTS_PATH = '/social?tab=requests';

/** List of signed-in devices (where a session can be ended). */
export const DEVICES_PATH = '/devices';
