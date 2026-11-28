import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseEnumPipe,
  Patch,
  Query,
  Res,
  Post,
  Delete,
  Body,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { perMinute } from '../common/throttle.util';
import {
  AUTH_PROVIDER,
  DATA_EXPORT_PER_MINUTE,
  type AuthProvider,
} from './users.constants';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import {
  RESULT_TRUNCATED_HEADER,
  type ListMeta,
} from '../common/pagination.util';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { SuspendUserDto, BanUserDto } from './dto/update-user-status.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

// Only the account owner or an ADMIN can see a user's detailed
// profile / OAuth identities. UUIDs are not secret (they appear
// in the public avatar path), so this can NEVER depend only on
// "who knows the ID".
function assertSelfOrAdmin(me: AuthenticatedUser, targetId: string): void {
  if (me.id !== targetId && me.role !== Role.ADMIN) {
    throw new ForbiddenException(
      'You do not have permission to access this resource.',
    );
  }
}

@ApiTags('User')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me/export')
  @Throttle(perMinute(DATA_EXPORT_PER_MINUTE))
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Exports all data for the authenticated user in JSON format (GDPR)',
  })
  async exportMyData(@CurrentUser() user: AuthenticatedUser) {
    // Now "user" is absolutely guaranteed to exist thanks to JwtAuthGuard
    return this.usersService.exportUserData(user.id);
  }

  // List all users -> ADMIN ONLY!
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard) // Attach the route guard
  @Roles(Role.ADMIN) // Requires the ADMIN role
  @ApiBearerAuth() // Shows the lock icon in Swagger
  @ApiOperation({
    summary: 'Gets the list of all users (Admin only)',
  })
  // q/limit/cursor/paginated optional: without them it returns the usual array.
  async findAll(
    @Query() query: ListUsersQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta: ListMeta = {};
    const result = await this.usersService.findAll(query, meta);
    if (meta.truncated) res.setHeader(RESULT_TRUNCATED_HEADER, 'true');
    return result;
  }

  // User profile, only the owner or an ADMIN. Before this fix,
  // this route was completely open and returned the whole User
  // (including supabaseAuthId) to any unauthenticated request.
  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Gets a user's data by ID (self or admin only)" })
  @ApiParam({ name: 'id', description: 'User UUID' })
  findOne(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    assertSelfOrAdmin(me, id);
    return this.usersService.findOne(id);
  }

  // All external accounts (providers) for a user. Before this fix,
  // this route returned plaintext accessToken/refreshToken of the
  // OAuth providers (Google/GitHub/Discord) with no authentication at all.
  @Get(':id/providers')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Gets which external accounts are linked to the user (self or admin only)',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  getProviders(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    assertSelfOrAdmin(me, id);
    return this.usersService.getProviders(id);
  }

  // A specific external account for a user, same fix.
  @Get(':id/providers/:provider')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Gets whether a specific provider (e.g. google, github) is linked (self or admin only)',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiParam({
    name: 'provider',
    description: 'Provider name',
    example: 'github',
  })
  getProviderAccount(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('provider', new ParseEnumPipe(AUTH_PROVIDER)) provider: AuthProvider,
  ) {
    assertSelfOrAdmin(me, id);
    return this.usersService.getProviderAccount(id, provider);
  }

  // "Data portability" export (self or admin), same access rule as
  // the rest: only the owner or an ADMIN.
  @Get(':id/export')
  @Throttle(perMinute(DATA_EXPORT_PER_MINUTE))
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Exports a user's full data as JSON (self or admin only)",
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  exportData(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    assertSelfOrAdmin(me, id);
    return this.usersService.exportUserData(id);
  }

  // Update of another user (name and/or role) -> ADMIN ONLY.
  // Explicitly blocked: an admin cannot use this route to demote
  // themselves, which could leave the platform without any active
  // admin if they were the last one. To change one's OWN name, the
  // correct flow is still PATCH /auth/me.
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Updates a user's name/role (Admin only)" })
  @ApiParam({ name: 'id', description: 'User UUID' })
  update(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(me.id, id, dto);
  }

  // Deletes another user -> ADMIN ONLY. Explicitly blocked for one's
  // own account: DELETE /auth/me already exists for that and handles the
  // session (clears the cookies) in a way this route cannot.
  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Deletes a user account (Admin only)' })
  @ApiParam({ name: 'id', description: 'User UUID' })
  async remove(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.usersService.remove(me.id, id);
    return { message: 'User deleted.' };
  }

  // - Ban / suspend --------------------------------------------------
  // ADMIN only, and never against one's own account (same reasoning as
  // update()/remove() above), otherwise an admin could block themselves
  // and, if they were the last admin, nobody could undo it.

  @Post(':id/suspend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Temporarily suspends a user account until a given date (Admin only)',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  suspend(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendUserDto,
  ) {
    return this.usersService.suspendUser(me.id, id, dto);
  }

  @Post(':id/ban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Permanently bans a user account (Admin only)' })
  @ApiParam({ name: 'id', description: 'User UUID' })
  ban(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BanUserDto,
  ) {
    return this.usersService.banUser(me.id, id, dto);
  }

  @Post(':id/reactivate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Lifts a ban or ends a suspension early, restoring ACTIVE status (Admin only)',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  reactivate(
    @CurrentUser() me: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.reactivateUser(me.id, id);
  }
}
