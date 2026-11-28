import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import type { Express } from 'express';
import { createQuizImportBodyParser } from './quizzes/quiz-import-body';
import { getFrontendUrl } from './config/app.config';
import { RESULT_TRUNCATED_HEADER } from './common/pagination.util';
import { JsonLogger } from './common/logger/json-logger.service';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { isMaintenanceMode } from './common/guards/maintenance.guard';
import {
  REQUEST_ID_HEADER,
  requestIdMiddleware,
} from './common/middleware/request-id.middleware';

// Variables required for the backend to work securely. If
// any one is missing, the app must not start silently with a
// weak fallback (e.g. empty JWT_SECRET). This would actually have happened
// before this fix, and a configuration error on Render would go
// unnoticed until someone exploited the flaw.
const REQUIRED_ENV_VARS = [
  'JWT_SECRET',
  'API_KEY_SECRET',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  // Encrypts the OAuth accessToken/refreshToken (Google/GitHub/Discord) before
  // they go into the Identity table, see auth/crypto/token-cipher.ts.
  // Generate a value with: openssl rand -base64 32
  'TOKEN_ENCRYPTION_KEY',
  // Without these, the OAuth Strategies (see auth/strategies/*.ts) started
  // silently with clientSecret === '' instead of failing loudly: a
  // misconfigured provider on Render went unnoticed until someone
  // tried to log in with that provider and failed in a confusing way.
  'GOOGLE_CLIENT_SECRET',
  'GITHUB_CLIENT_SECRET',
  'DISCORD_CLIENT_SECRET',
  // Client IDs and callbacks for the same reason: a '' here only broke on the
  // first login with that provider, with an unclear provider error.
  'GOOGLE_CLIENT_ID',
  'GITHUB_CLIENT_ID',
  'DISCORD_CLIENT_ID',
  'GOOGLE_CALLBACK_URL',
  'GITHUB_CALLBACK_URL',
  'DISCORD_CALLBACK_URL',
] as const;

// Only required in production: in local development they have a safe default
// value (see config/app.config.ts). Without FRONTEND_URL in production,
// CORS, OAuth redirects and email links silently pointed
// to http://localhost:5173.
const REQUIRED_IN_PRODUCTION_ENV_VARS = ['FRONTEND_URL'] as const;

const DEFAULT_PORT = 3000;

function assertRequiredEnvVars(): void {
  const required: readonly string[] =
    process.env.NODE_ENV === 'production'
      ? [...REQUIRED_ENV_VARS, ...REQUIRED_IN_PRODUCTION_ENV_VARS]
      : REQUIRED_ENV_VARS;
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }
}

async function bootstrap() {
  assertRequiredEnvVars();

  const app = await NestFactory.create(AppModule);
  app.useLogger(new JsonLogger());

  // In production we run behind the Render proxy (and its firewall already
  // filters most of the junk before it gets here). Without this, req.ip
  // would always be the internal IP of the proxy, not that of the real client, which
  // broke both the ThrottlerGuard (counted everything as a single
  // IP, or blocked everyone at once) and the SecurityLog entries
  // written on each block (see LoggingThrottlerGuard), which all ended up
  // with the same useless IP. "1" = trust only the first hop of
  // X-Forwarded-For (the Render proxy), not an arbitrary chain.
  const httpAdapter = app.getHttpAdapter().getInstance() as Express;
  httpAdapter.set('trust proxy', 1);

  // Without this, Nest NEVER calls onModuleDestroy() on providers (e.g.
  // PrismaService.$disconnect(), see prisma.service.ts) when the
  // process receives SIGTERM (docker compose restarting because of
  // watch mode, or Render deploying). DB connections were left
  // hanging in the pooler until they expired on their own by timeout. With a few
  // restarts in a row, that was already enough to exhaust the limit of 15
  // pooler connections in "session" mode (EMAXCONNSESSION).
  app.enableShutdownHooks();

  // Before everything else, so the id exists in any log/error of the request.
  app.use(requestIdMiddleware);
  app.use(helmet());
  // Gzips every JSON response over ~1KB by default (the compression
  // package's own threshold) - a task list of any real size is mostly
  // repeated key names ("title", "progressStatus", "difficulty", ...),
  // which compresses extremely well. Needs `npm install compression
  // @types/compression` in the backend - wasn't already a dependency.
  app.use(compression());
  // Required for JwtStrategy and CsrfGuard to be able to read
  // req.cookies. Without this, req.cookies is always undefined.
  app.use(cookieParser());
  // Only the exact quiz import POST accepts a larger body (the quiz text
  // up to 1 MB, escaped in a JSON string); everything else keeps the Nest
  // default limit. Runs before the global parser, which skips already read requests.
  // quizImportBodyOnly returns an anonymous function on purpose: Nest only
  // registers its JSON parser if there is not already a layer named
  // "jsonParser", and the express json() has that name (without the wrapper, all
  // other routes were left without a body). The reviver only lets through
  // { quizJson: text } (see quiz-import-body.ts).
  app.use(createQuizImportBodyParser());

  app.enableCors({
    origin: getFrontendUrl(),
    credentials: true,
    // Without this the browser hides the header from the frontend JS (cross-origin).
    exposedHeaders: [REQUEST_ID_HEADER, RESULT_TRUNCATED_HEADER],
  });

  // A single ValidationPipe instance (the previous duplicate, without
  // forbidNonWhitelisted/transform, was harmless but redundant and
  // confusing, it was always overridden by this one).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Prisma errors that no service handled: 404/409/400 instead of 500.
  app.useGlobalFilters(new PrismaExceptionFilter());

  const isProd = process.env.NODE_ENV === 'production';

  if (isMaintenanceMode()) {
    // MaintenanceGuard (global, see app.module.ts) is what actually
    // enforces this on every request past this point - this is just a
    // startup breadcrumb so "why is everything 503ing" isn't a mystery
    // the first time someone checks the deploy logs.
    new JsonLogger().warn(
      'MAINTENANCE_MODE is enabled - all non-/health requests will 503.',
      'Bootstrap',
    );
  }

  // Swagger only in non-production: in prod it gives any visitor the full
  // map of API routes and DTOs for free, with no need at all.
  if (!isProd) {
    const config = new DocumentBuilder()
      .setTitle('Productivity Maxing API')
      .setDescription('The professional API to manage Areas and Tasks')
      .setVersion('1.0')
      .addTag('User')
      .addTag('Area')
      .addTag('Task')
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  // PORT comes from the environment (Render sets it); 3000 in development.
  await app.listen(Number(process.env.PORT) || DEFAULT_PORT);
}
void bootstrap();
