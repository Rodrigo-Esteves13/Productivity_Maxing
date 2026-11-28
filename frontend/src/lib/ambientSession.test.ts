import { describe, expect, it } from 'vitest';
import { AMBIENT_IDLE, reduceAmbientSession, type AmbientSessionState } from './ambientSession';

const playingFree: AmbientSessionState = { playing: true, boundSessionId: null };
const playingBound: AmbientSessionState = { playing: true, boundSessionId: 's1' };

describe('reduceAmbientSession', () => {
  it('start turns on and saves the active session', () => {
    expect(reduceAmbientSession(AMBIENT_IDLE, { type: 'start', sessionId: 's1' })).toEqual(playingBound);
    expect(reduceAmbientSession(AMBIENT_IDLE, { type: 'start', sessionId: null })).toEqual(playingFree);
  });

  it('stop e signedOut desligam; parado fica igual', () => {
    expect(reduceAmbientSession(playingBound, { type: 'stop' })).toBe(AMBIENT_IDLE);
    expect(reduceAmbientSession(playingFree, { type: 'signedOut' })).toBe(AMBIENT_IDLE);
    expect(reduceAmbientSession(AMBIENT_IDLE, { type: 'stop' })).toBe(AMBIENT_IDLE);
  });

  it('stops when the linked session ends or changes', () => {
    expect(reduceAmbientSession(playingBound, { type: 'session', sessionId: null })).toBe(AMBIENT_IDLE);
    expect(reduceAmbientSession(playingBound, { type: 'session', sessionId: 's2' })).toBe(AMBIENT_IDLE);
  });

  it('continues with the same session', () => {
    expect(reduceAmbientSession(playingBound, { type: 'session', sessionId: 's1' })).toBe(playingBound);
  });

  it('sound with no session: continues without one and links to one that starts later', () => {
    expect(reduceAmbientSession(playingFree, { type: 'session', sessionId: null })).toBe(playingFree);
    const bound = reduceAmbientSession(playingFree, { type: 'session', sessionId: 's9' });
    expect(bound).toEqual({ playing: true, boundSessionId: 's9' });
    expect(reduceAmbientSession(bound, { type: 'session', sessionId: null })).toBe(AMBIENT_IDLE);
  });

  it('session events with the sound stopped do nothing', () => {
    expect(reduceAmbientSession(AMBIENT_IDLE, { type: 'session', sessionId: 's1' })).toBe(AMBIENT_IDLE);
  });
});
