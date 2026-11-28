// "Playing" state of the background sound and the rule for when it stops by itself.
// Pure (no Web Audio, no React) so it can be tested: the provider only applies events.
export interface AmbientSessionState {
  playing: boolean;
  // Study session that was active when the sound started (null = no session).
  boundSessionId: string | null;
}

export type AmbientSessionEvent =
  | { type: 'start'; sessionId: string | null }
  | { type: 'stop' }
  // The active session changed (new id, or null when it ended).
  | { type: 'session'; sessionId: string | null }
  | { type: 'signedOut' };

export const AMBIENT_IDLE: AmbientSessionState = { playing: false, boundSessionId: null };

// Returns the SAME object when nothing changes, so the caller can compare by reference.
export function reduceAmbientSession(
  state: AmbientSessionState,
  event: AmbientSessionEvent,
): AmbientSessionState {
  switch (event.type) {
    case 'start':
      return { playing: true, boundSessionId: event.sessionId };
    case 'stop':
    case 'signedOut':
      return state.playing ? AMBIENT_IDLE : state;
    case 'session': {
      if (!state.playing) return state;
      // Sound on with no session: if one starts, it will now end with it.
      if (state.boundSessionId === null) {
        return event.sessionId === null ? state : { playing: true, boundSessionId: event.sessionId };
      }
      return event.sessionId === state.boundSessionId ? state : AMBIENT_IDLE;
    }
  }
}
