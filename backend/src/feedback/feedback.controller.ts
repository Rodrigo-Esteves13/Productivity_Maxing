import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiKeyScope, Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtOrApiKeyAuthGuard } from '../auth/guards/jwt-or-api-key-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ApiKeyScopeGuard } from '../auth/guards/api-key-scope.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireApiKeyScope } from '../auth/decorators/require-api-key-scope.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { FeedbackService } from './feedback.service';
import {
  CreateFeedbackDto,
  UpdateOwnFeedbackDto,
  UserReplyFeedbackDto,
} from './dto/create-feedback.dto';
import {
  MuteFeedbackDto,
  RejectFeedbackDto,
  ReplyFeedbackDto,
  ResolveFeedbackDto,
} from './dto/moderate-feedback.dto';
import { QueryFeedbackDto } from './dto/query-feedback.dto';
import { perMinute } from '../common/throttle.util';
import {
  FEEDBACK_CREATE_PER_MINUTE,
  FEEDBACK_MODERATE_PER_MINUTE,
} from './feedback.constants';

@ApiTags('Feedback')
@ApiBearerAuth()
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(FEEDBACK_CREATE_PER_MINUTE))
  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFeedbackDto,
  ) {
    return this.feedback.create(user.id, dto);
  }

  // Literal routes before those with :id.
  @UseGuards(JwtAuthGuard)
  @Get('mine')
  @ApiOperation({ summary: 'Feedback sent by the current user, with replies' })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.feedback.listMine(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(FEEDBACK_CREATE_PER_MINUTE))
  @Delete('mine/:id')
  @ApiOperation({ summary: 'Deletes one of the current user own feedbacks' })
  deleteMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.feedback.deleteMine(user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(FEEDBACK_CREATE_PER_MINUTE))
  @Patch('mine/:id')
  @ApiOperation({
    summary: 'Edits an own feedback while it is open and without a reply',
  })
  updateMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOwnFeedbackDto,
  ) {
    return this.feedback.updateMine(user.id, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(FEEDBACK_CREATE_PER_MINUTE))
  @Patch('mine/:id/reply')
  @ApiOperation({
    summary: 'Writes or edits the author answer to the admin reply',
  })
  replyMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UserReplyFeedbackDto,
  ) {
    return this.feedback.replyAsAuthor(user.id, id, dto);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @Get()
  @ApiOperation({
    summary:
      'All feedback (Admin). Without query params returns a capped array; with any, a filtered page',
  })
  list(@Query() query: QueryFeedbackDto = {}) {
    const paged = Object.values(query).some((value) => value !== undefined);
    return paged ? this.feedback.listPage(query) : this.feedback.list();
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @Patch('users/:userId/muted')
  @ApiOperation({ summary: 'Blocks or allows a user sending feedback (Admin)' })
  setMuted(
    @CurrentUser() me: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: MuteFeedbackDto,
  ) {
    return this.feedback.setMuted(me.id, userId, dto.muted);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @Patch(':id/resolved')
  setResolved(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveFeedbackDto,
  ) {
    return this.feedback.setResolved(id, dto.isResolved);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @Throttle(perMinute(FEEDBACK_MODERATE_PER_MINUTE))
  @Post(':id/reply')
  @ApiOperation({
    summary: 'Replies to the author, optionally resolving (Admin)',
  })
  reply(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyFeedbackDto) {
    return this.feedback.reply(id, dto);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @Throttle(perMinute(FEEDBACK_MODERATE_PER_MINUTE))
  @Post(':id/reject')
  @ApiOperation({
    summary: 'Declines the feedback with an optional reason (Admin)',
  })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectFeedbackDto,
  ) {
    return this.feedback.reject(id, dto.reason);
  }
}
