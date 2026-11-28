import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { CommuteMode } from '@prisma/client';
import { getGoogleMapsApiKey } from '../config/app.config';
import {
  CircuitBreaker,
  CircuitOpenError,
} from '../common/circuit-breaker.util';
import {
  MAPS_BREAKER_FAILURE_THRESHOLD,
  MAPS_BREAKER_OPEN_MS,
  MAPS_TIMEOUT_MS,
} from '../common/http-resilience.constants';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../common/time.constants';

const SECONDS_PER_MINUTE = MS_PER_MINUTE / MS_PER_SECOND;
const DISTANCE_MATRIX_URL =
  'https://maps.googleapis.com/maps/api/distancematrix/json';
const MAPS_CLIENT_NAME = 'Distance Matrix';

// Statuses meaning the service (or the key/quota) is down, and not that
// the addresses are wrong: only these count towards opening the circuit.
const SERVICE_FAILURE_STATUSES = new Set([
  'OVER_QUERY_LIMIT',
  'OVER_DAILY_LIMIT',
  'REQUEST_DENIED',
  'UNKNOWN_ERROR',
]);

// Only the fields we actually read from the response.
interface DistanceMatrixResponse {
  status: string;
  error_message?: string;
  rows?: {
    elements?: {
      status: string;
      duration?: { value: number; text: string };
    }[];
  }[];
}

/**
 * The only place that talks to the Google Distance Matrix API. Used by the
 * home-campus commute (ScheduleService) and by the commute from home to
 * work/event place (CommitmentsService).
 */
@Injectable()
export class DistanceMatrixService {
  private readonly logger = new Logger(DistanceMatrixService.name);
  // With Google down (or quota exhausted) it stops trying for a
  // while: the itinerary uses the default estimate and the commute returns
  // 503, which the frontend already treats as "fill in by hand".
  private readonly breaker = new CircuitBreaker({
    name: MAPS_CLIENT_NAME,
    failureThreshold: MAPS_BREAKER_FAILURE_THRESHOLD,
    openDurationMs: MAPS_BREAKER_OPEN_MS,
  });

  /** Travel minutes (one way) between two addresses. */
  async getTravelMinutes(
    origin: string,
    destination: string,
    mode: CommuteMode,
  ): Promise<number> {
    const apiKey = getGoogleMapsApiKey();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Automatic commute estimation is not configured on this server. Set commuteMinutes manually instead.',
      );
    }

    const url = new URL(DISTANCE_MATRIX_URL);
    url.searchParams.set('origins', origin);
    url.searchParams.set('destinations', destination);
    // Google uses lowercase modes; the Prisma enum is uppercase.
    url.searchParams.set('mode', mode.toLowerCase());
    url.searchParams.set('key', apiKey);

    let payload: DistanceMatrixResponse;
    try {
      payload = await this.breaker.execute(
        async () => {
          const res = await fetch(url.toString(), {
            signal: AbortSignal.timeout(MAPS_TIMEOUT_MS),
          });
          return (await res.json()) as DistanceMatrixResponse;
        },
        { isFailureResult: (p) => SERVICE_FAILURE_STATUSES.has(p.status) },
      );
    } catch (error) {
      if (error instanceof CircuitOpenError) {
        throw new ServiceUnavailableException(
          'The maps service is temporarily unavailable. Try again later, or set the commute time manually.',
        );
      }
      // Only the message: the URL has the key and never goes into the log.
      this.logger.error(
        `Failed to contact the Distance Matrix API: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw new InternalServerErrorException(
        'Could not reach the maps service. Try again later.',
      );
    }

    const element = payload.rows?.[0]?.elements?.[0];
    if (
      payload.status !== 'OK' ||
      !element ||
      element.status !== 'OK' ||
      !element.duration
    ) {
      // The detail (invalid key, quota, ZERO_RESULTS...) stays only in the server
      // log: it never goes to the client, to avoid leaking info about the key.
      this.logger.warn(
        `Distance Matrix returned an error: payload.status=${payload.status}` +
          (payload.error_message
            ? `, error_message="${payload.error_message}"`
            : '') +
          (element
            ? `, element.status=${element.status}`
            : ', no element in the response'),
      );
      throw new BadRequestException(
        "Couldn't calculate a route between those two addresses. Check them and try again, or set the commute time manually.",
      );
    }

    return Math.round(element.duration.value / SECONDS_PER_MINUTE);
  }
}
