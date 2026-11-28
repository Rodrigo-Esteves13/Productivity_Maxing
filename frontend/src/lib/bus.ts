// Single notice bus between parts of the app that share neither context
// nor props (Social cards, assessments, global modals). Typed: each
// name has its payload in BusEvents. In memory only, each tab has its
// own. Per domain versioned data lives in lib/domainEvents.ts.
import type { Task } from '../types/models';

export interface BusEvents {
  // Something pending in Social changed (accepted/refused a request or invite):
  // counters and lists read again without waiting for polling.
  'social:changed': void;
  // The teacher note changed in this course: the server copies it to the other
  // courses of the same teacher, which read again.
  'areaRatings:teacherChanged': { areaId: string };
  // Tasks completed past the deadline: open the "did you finish on time?" question.
  'tasks:askOnTime': Task[];
  // The answer was saved: open lists swap the task for the new one.
  'tasks:onTimeSaved': Task;
  // Something Google Calendar should reflect changed. force = open the modal
  // even without changes (manual button).
  'calendar:syncReview': { force: boolean };
}

export type BusEventName = keyof BusEvents;
export type BusListener<K extends BusEventName> = (payload: BusEvents[K]) => void;
type EmitArgs<K extends BusEventName> = BusEvents[K] extends void ? [] : [payload: BusEvents[K]];

const listeners = new Map<BusEventName, Set<BusListener<BusEventName>>>();

function listenersFor<K extends BusEventName>(name: K): Set<BusListener<K>> {
  let set = listeners.get(name);
  if (!set) {
    set = new Set();
    listeners.set(name, set);
  }
  // The Map keeps all names together; each Set only gets listeners of its own name.
  return set as unknown as Set<BusListener<K>>;
}

// Subscribes to a notice. Returns the unsubscribe.
export function on<K extends BusEventName>(name: K, listener: BusListener<K>): () => void {
  const set = listenersFor(name);
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

// Synchronous delivery, like the window events it replaces: whoever subscribes
// during delivery only gets the next one, whoever unsubscribes during delivery no
// longer gets this one, and an error in one listener does not stop the others.
export function emit<K extends BusEventName>(name: K, ...args: EmitArgs<K>): void {
  const set = listenersFor(name);
  const payload = args[0] as BusEvents[K];
  for (const listener of [...set]) {
    if (!set.has(listener)) continue;
    try {
      listener(payload);
    } catch (error) {
      // Remains visible in the console and in global error telemetry.
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}
