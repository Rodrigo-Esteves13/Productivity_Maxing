import { Injectable, Logger } from '@nestjs/common';
import type { CommuteMode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getGoogleMapsApiKey } from '../config/app.config';
import { MS_PER_DAY } from '../common/time.constants';
import { DistanceMatrixService } from './distance-matrix.service';

// Stored times are valid for 60 days (routes change little); after that it
// asks Google again the next time it is needed.
const TRAVEL_TIME_TTL_MS = 60 * MS_PER_DAY;
// Maximum new Google requests per itinerary calculation: limits cost and
// latency (the remaining pairs use the default estimate and are left for
// next time).
const MAX_LOOKUPS_PER_CALL = 10;

export interface TravelPair {
  origin: string;
  destination: string;
  mode: CommuteMode;
}

// Address as key: the same address written with different spaces/capitalization
// is equal.
export function normalizeAddress(address: string): string {
  return address.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function travelPairKey(pair: TravelPair): string {
  return `${pair.origin}|${pair.destination}|${pair.mode}`;
}

/**
 * Travel times between addresses with a DB cache (TravelTime). Never throws:
 * a pair without an answer is left out and the itinerary uses the default
 * estimate (the home-destination trip).
 */
@Injectable()
export class TravelTimesService {
  private readonly logger = new Logger(TravelTimesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly distanceMatrix: DistanceMatrixService,
  ) {}

  /**
   * Minutes for each requested pair (travelPairKey key). `allowLookups: false`
   * only uses the cache (e.g. public .ics feed, which must not generate costs).
   */
  async resolve(
    userId: string,
    pairs: TravelPair[],
    options: { allowLookups?: boolean; now?: number } = {},
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    const unique = new Map(pairs.map((p) => [travelPairKey(p), p]));
    if (unique.size === 0) return result;

    const now = options.now ?? Date.now();
    const freshAfter = new Date(now - TRAVEL_TIME_TTL_MS);
    const origins = [
      ...new Set(
        [...unique.values()].flatMap((p) => [p.origin, p.destination]),
      ),
    ];
    const cached = await this.prisma.travelTime.findMany({
      where: { userId, origin: { in: origins }, destination: { in: origins } },
      select: {
        origin: true,
        destination: true,
        mode: true,
        minutes: true,
        updatedAt: true,
      },
    });
    const fresh = new Map<string, number>();
    const stale = new Map<string, number>();
    for (const row of cached) {
      const key = travelPairKey(row);
      (row.updatedAt >= freshAfter ? fresh : stale).set(key, row.minutes);
    }

    const missing: TravelPair[] = [];
    for (const [key, pair] of unique) {
      // The reverse direction works if this one is not stored yet.
      const reverseKey = travelPairKey({
        origin: pair.destination,
        destination: pair.origin,
        mode: pair.mode,
      });
      const known = fresh.get(key) ?? fresh.get(reverseKey);
      if (known !== undefined) result.set(key, known);
      else missing.push(pair);
    }

    const canLookUp =
      (options.allowLookups ?? true) && getGoogleMapsApiKey() !== null;
    const toLookUp = canLookUp ? missing.slice(0, MAX_LOOKUPS_PER_CALL) : [];
    for (const pair of toLookUp) {
      const minutes = await this.lookUp(userId, pair);
      if (minutes !== null) result.set(travelPairKey(pair), minutes);
    }

    // What got no new answer uses an old value, if there is one.
    for (const pair of missing) {
      const key = travelPairKey(pair);
      if (result.has(key)) continue;
      const old = stale.get(key);
      if (old !== undefined) result.set(key, old);
    }
    return result;
  }

  private async lookUp(
    userId: string,
    pair: TravelPair,
  ): Promise<number | null> {
    try {
      const minutes = await this.distanceMatrix.getTravelMinutes(
        pair.origin,
        pair.destination,
        pair.mode,
      );
      await this.prisma.travelTime.upsert({
        where: {
          userId_origin_destination_mode: {
            userId,
            origin: pair.origin,
            destination: pair.destination,
            mode: pair.mode,
          },
        },
        create: { userId, ...pair, minutes },
        update: { minutes },
      });
      return minutes;
    } catch {
      // Detail already logged by DistanceMatrixService; never the address here.
      this.logger.warn('Travel time lookup failed for one address pair.');
      return null;
    }
  }
}
