import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AmbientSoundContext } from './ambient-sound-context';
import { useAuth } from './useAuth';
import { useActiveStudySession } from './useActiveStudySession';
import { useAmbientSoundPref } from '../hooks/useAmbientSoundPref';
import { createAmbientEngine, type AmbientEngine, type AmbientKind } from '../lib/ambientNoise';
import {
  AMBIENT_IDLE,
  reduceAmbientSession,
  type AmbientSessionEvent,
  type AmbientSessionState,
} from '../lib/ambientSession';

// Mounted once (App.tsx, inside StudySessionProvider): it owns the audio
// engine, so the sound does not die when leaving the Focus page. The
// AudioContext is only created inside play() (a click) and is closed in
// stop(), when the session ends, on sign out or on unmount. It never
// plays by itself on load.
export function AmbientSoundProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const { activeSession } = useActiveStudySession();
  const { pref, setPref } = useAmbientSoundPref();
  const sessionId = activeSession?.id ?? null;

  const engineRef = useRef<AmbientEngine | null>(null);
  const stateRef = useRef<AmbientSessionState>(AMBIENT_IDLE);
  const [state, setState] = useState<AmbientSessionState>(AMBIENT_IDLE);
  const [failed, setFailed] = useState(false);

  const getEngine = useCallback(() => {
    engineRef.current ??= createAmbientEngine();
    return engineRef.current;
  }, []);

  const apply = useCallback((event: AmbientSessionEvent) => {
    const next = reduceAmbientSession(stateRef.current, event);
    if (next === stateRef.current) return next;
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  // The session ended (or changed) / signed out: stops the sound.
  useEffect(() => {
    const next = apply(isAuthenticated ? { type: 'session', sessionId } : { type: 'signedOut' });
    if (!next.playing) engineRef.current?.stop();
  }, [apply, isAuthenticated, sessionId]);

  useEffect(
    () => () => {
      engineRef.current?.stop();
    },
    [],
  );

  const stop = useCallback(() => {
    engineRef.current?.stop();
    apply({ type: 'stop' });
  }, [apply]);

  const play = useCallback(
    (kind: AmbientKind = pref.kind) => {
      try {
        getEngine().play(kind, pref.volume);
        apply({ type: 'start', sessionId });
        setFailed(false);
      } catch {
        // Browser without Web Audio (very old) or blocked.
        engineRef.current?.stop();
        apply({ type: 'stop' });
        setFailed(true);
      }
    },
    [apply, getEngine, pref.kind, pref.volume, sessionId],
  );

  const toggle = useCallback(() => {
    if (stateRef.current.playing) stop();
    else play();
  }, [play, stop]);

  const setKind = useCallback(
    (kind: AmbientKind) => {
      setPref({ ...pref, kind });
      if (stateRef.current.playing) play(kind);
    },
    [pref, play, setPref],
  );

  const setVolume = useCallback(
    (volume: number) => {
      setPref({ ...pref, volume });
      engineRef.current?.setVolume(volume);
    },
    [pref, setPref],
  );

  const value = useMemo(
    () => ({
      kind: pref.kind,
      volume: pref.volume,
      isPlaying: state.playing,
      failed,
      play,
      stop,
      toggle,
      setKind,
      setVolume,
    }),
    [pref.kind, pref.volume, state.playing, failed, play, stop, toggle, setKind, setVolume],
  );

  return <AmbientSoundContext.Provider value={value}>{children}</AmbientSoundContext.Provider>;
}
