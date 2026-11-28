import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { SOFT_DELETE_MODELS, softDeleteExtension } from './soft-delete';

// Prisma's default connection_limit, when the DATABASE_URL doesn't set one
// explicitly, is `num_physical_cpus * 2 + 1`. On Render's smaller
// instances (0.5-1 vCPU) that rounds down to a very small pool - every
// concurrent request beyond that count queues behind the ones already
// holding a connection, which shows up as "the app feels fine with one
// user open, but grinds under a few concurrent requests" (e.g. the task
// import in tasks.service.ts firing several creates at once, or just a
// couple of users loading the Dashboard's several parallel widget
// fetches at the same moment). Setting this explicitly, sized to the
// actual DB tier rather than to however many CPUs the web container
// happens to have, removes that single choke point.
//
// NOTE for Rodrigo: the schema.prisma comment says the runtime URL is the
// PgBouncer *transaction*-mode pooler on port 6543, but per what you told
// me earlier, DATABASE_URL was reverted to port 5432 *session* mode
// because transaction mode broke prepared statements - that comment in
// schema.prisma looks stale (harmless either way, comments don't affect
// runtime, only the actual env var does) but worth fixing so the next
// person reading it isn't misled. If DATABASE_URL is really direct
// session-mode Postgres (not pooled), DEFAULT_CONNECTION_LIMIT below is
// real physical Postgres connections - keep it comfortably under whatever
// your Supabase plan's max_connections is, with headroom for
// Studio/migrations/other clients.
const DEFAULT_CONNECTION_LIMIT = 10;
const DEFAULT_POOL_TIMEOUT_SECONDS = 20;

// Queries above this (ms) go to the log as a warning. Configurable without a
// code redeploy: SLOW_QUERY_MS on Render.
const DEFAULT_SLOW_QUERY_MS = 500;
const MAX_LOGGED_QUERY_CHARS = 300;

export function getSlowQueryThresholdMs(
  raw: string | undefined = process.env.SLOW_QUERY_MS,
): number {
  const parsed = Number(raw);
  return raw && Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_SLOW_QUERY_MS;
}

/**
 * Logs a warning if the query took longer than the threshold. Logs only the SQL with
 * placeholders ($1, $2...) and the duration, NEVER e.params, which carries personal
 * data. Returns true if it warned.
 */
export function logIfSlowQuery(
  logger: Pick<Logger, 'warn'>,
  event: Pick<Prisma.QueryEvent, 'query' | 'duration'>,
  thresholdMs: number,
): boolean {
  if (event.duration <= thresholdMs) return false;
  logger.warn(
    `Slow query (${event.duration}ms > ${thresholdMs}ms): ${event.query.slice(0, MAX_LOGGED_QUERY_CHARS)}`,
  );
  return true;
}

function buildDatasourceUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined; // let Prisma's own "DATABASE_URL missing" error fire, unchanged

  const url = new URL(raw);
  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set(
      'connection_limit',
      process.env.DB_CONNECTION_LIMIT ?? String(DEFAULT_CONNECTION_LIMIT),
    );
  }
  if (!url.searchParams.has('pool_timeout')) {
    url.searchParams.set(
      'pool_timeout',
      process.env.DB_POOL_TIMEOUT_SECONDS ??
        String(DEFAULT_POOL_TIMEOUT_SECONDS),
    );
  }
  return url.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient<Prisma.PrismaClientOptions, 'query'>
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const datasourceUrl = buildDatasourceUrl();
    super({
      ...(datasourceUrl ? { datasourceUrl } : {}),
      log: [{ emit: 'event', level: 'query' }],
    });
    const thresholdMs = getSlowQueryThresholdMs();
    this.$on('query', (event) => {
      logIfSlowQuery(this.logger, event, thresholdMs);
    });
    this.useSoftDelete();
  }

  // $extends returns a new client, but the whole app injects this class: the
  // soft-deleted models and $transaction are redirected to the extended one.
  private useSoftDelete(): void {
    const extended = this.$extends(softDeleteExtension);
    for (const model of SOFT_DELETE_MODELS) {
      const delegate = `${model[0].toLowerCase()}${model.slice(1)}`;
      Object.defineProperty(this, delegate, {
        configurable: true,
        enumerable: true,
        get: () => extended[delegate as 'task' | 'notebookEntry'],
      });
    }
    Object.defineProperty(this, '$transaction', {
      configurable: true,
      value: extended.$transaction.bind(extended),
    });
  }

  async onModuleInit() {
    await this.$connect();
    // Visible in Render logs at boot - confirms which pool size actually
    // took effect (env override vs the default above) without having to
    // go digging through env vars to check.
    const effectiveLimit =
      process.env.DB_CONNECTION_LIMIT ?? String(DEFAULT_CONNECTION_LIMIT);
    this.logger.log(
      `Connected to database (connection_limit=${effectiveLimit})`,
    );
  }

  // Without this, Nest never closes the connection on shutdown (local watch mode
  // restarting, or Render deploying): the old connections were left
  // hanging in the pooler until they expired on their own by timeout, contributing
  // to exhausting the limit of simultaneous pooler connections in
  // "session" mode. See main.ts: app.enableShutdownHooks() is what ensures
  // this hook is actually called.
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
