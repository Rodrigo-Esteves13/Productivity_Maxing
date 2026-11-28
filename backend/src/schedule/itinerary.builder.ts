// PURE logic of a day itinerary (no Prisma, no network): given what the
// person has scheduled (classes, shifts, events), decides the trips. Between two
// consecutive items it only goes home if there is time to get there, stay at
// least HOME_MARGIN_MINUTES and be back in time; otherwise it goes straight from one
// place to the other. Used by the Google Calendar sync, the .ics feed and the
// study plan (ItineraryService).

// Minimum time at home that justifies going (below this one stays there).
export const HOME_MARGIN_MINUTES = 30;

export interface ItineraryStop {
  // Stable identity (e.g. "class:<id>", "shift:<id>"): goes into the trip
  // key, so the sync recognizes the same event from one day to the next.
  key: string;
  start: number; // minutes since midnight
  end: number;
  // Place where the item happens. Equal = same place (stay between the two).
  // null = unknown place (never "the same" as any other).
  placeKey: string | null;
  // Short name of the place, for trip titles ("Travel to <label>").
  label: string;
  // Home-place travel minutes (one way). 0 = no travel to count.
  fromHome: number;
}

export type ItineraryLegKind = 'from_home' | 'to_home' | 'between';

export interface ItineraryLeg {
  key: string;
  kind: ItineraryLegKind;
  start: number;
  end: number;
  toLabel: string;
  // Direct trip that does not fit in the gap: arrival is late.
  late: boolean;
}

// Direct travel minutes between two places (null = unknown).
export type BetweenResolver = (
  fromPlace: string,
  toPlace: string,
) => number | null;

function legFromHome(stop: ItineraryStop): ItineraryLeg {
  return {
    key: `home>${stop.key}`,
    kind: 'from_home',
    start: stop.start - stop.fromHome,
    end: stop.start,
    toLabel: stop.label,
    late: false,
  };
}

function legToHome(stop: ItineraryStop): ItineraryLeg {
  return {
    key: `${stop.key}>home`,
    kind: 'to_home',
    start: stop.end,
    end: stop.end + stop.fromHome,
    toLabel: 'home',
    late: false,
  };
}

// No direct estimate: uses the home-destination trip (what the app already did
// before), or the trip back home if the destination has no trip.
function directMinutes(
  prev: ItineraryStop,
  next: ItineraryStop,
  between: BetweenResolver,
): number {
  if (prev.placeKey !== null && next.placeKey !== null) {
    const known = between(prev.placeKey, next.placeKey);
    if (known !== null) return known;
  }
  return next.fromHome > 0 ? next.fromHome : prev.fromHome;
}

export function buildDayItinerary(
  stops: ItineraryStop[],
  between: BetweenResolver,
  homeMarginMinutes = HOME_MARGIN_MINUTES,
): ItineraryLeg[] {
  // Items with no place and no trip (e.g. online event) do not affect the route.
  const routed = stops
    .filter((s) => s.placeKey !== null || s.fromHome > 0)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (routed.length === 0) return [];

  const legs: ItineraryLeg[] = [];
  const first = routed[0];
  if (first.fromHome > 0) legs.push(legFromHome(first));

  for (let i = 1; i < routed.length; i++) {
    const prev = routed[i - 1];
    const next = routed[i];
    const gap = next.start - prev.end;
    // Overlapping: no trip in between.
    if (gap < 0) continue;

    const homeRoundTrip = prev.fromHome + homeMarginMinutes + next.fromHome;
    if (homeRoundTrip <= gap) {
      if (prev.fromHome > 0) legs.push(legToHome(prev));
      if (next.fromHome > 0) legs.push(legFromHome(next));
      continue;
    }

    const samePlace = prev.placeKey !== null && prev.placeKey === next.placeKey;
    if (samePlace) continue;

    const minutes = directMinutes(prev, next, between);
    if (minutes <= 0) continue;
    legs.push({
      key: `${prev.key}>${next.key}`,
      kind: 'between',
      start: prev.end,
      end: prev.end + minutes,
      toLabel: next.label,
      late: minutes > gap,
    });
  }

  const last = routed[routed.length - 1];
  if (last.fromHome > 0) legs.push(legToHome(last));
  return legs;
}

// Map day -> trips into a flat list (sync/feed format).
export function flattenItinerary(
  byDate: Map<string, ItineraryLeg[]>,
): { date: string; leg: ItineraryLeg }[] {
  return [...byDate].flatMap(([date, legs]) =>
    legs.map((leg) => ({ date, leg })),
  );
}
