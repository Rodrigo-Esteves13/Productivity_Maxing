import { ParseUUIDPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { AuthController } from './auth.controller';

// file-type is pure ESM (used by AvatarService), Jest does not transform it.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

type RouteArg = { index: number; data?: string; pipes?: unknown[] };

function idParamPipes(method: keyof AuthController): unknown[] {
  const args = (Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    AuthController,
    method,
  ) ?? {}) as Record<string, RouteArg>;
  const idArg = Object.values(args).find((arg) => arg.data === 'id');
  return idArg?.pipes ?? [];
}

// S-22: route ids validated before reaching the DB (400 instead of 500).
describe('AuthController :id params use ParseUUIDPipe', () => {
  it.each(['renameApiKey', 'revokeApiKey', 'revokeSession'] as const)(
    '%s',
    (method) => {
      expect(idParamPipes(method)).toContain(ParseUUIDPipe);
    },
  );
});
