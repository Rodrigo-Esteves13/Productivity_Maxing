import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { NotebookService } from './notebook.service';
import { NotebookCollabService } from './notebook-collab.service';
import { NotebookSharedWithMeService } from './notebook-shared-with-me.service';
import { SharedEditDto } from './dto/shared-edit.dto';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  NOTEBOOK_SHARE_ACCESS_REQUESTS_PER_MINUTE,
  NOTEBOOK_SHARE_EDITS_PER_MINUTE,
  NOTEBOOK_SHARE_READS_PER_MINUTE,
} from './notebook.constants';

// Controller deliberately separate from NotebookController: that one has
// @UseGuards(JwtAuthGuard) on the whole class, and this is the exact opposite.
// The point of a shared lesson is that someone WITHOUT an account can open it
// (at least in PUBLIC mode, see getSharedEntry). The token (UUID generated
// on the server, never chosen by the client) is the only credential that
// proves knowledge of the link; there is no class guard here at all.
@ApiTags('Notebook')
@Controller('notebook/shared')
export class NotebookShareController {
  constructor(
    private readonly notebookService: NotebookService,
    private readonly collabService: NotebookCollabService,
    private readonly sharedWithMe: NotebookSharedWithMeService,
  ) {}

  // Declared BEFORE ':token', otherwise 'with-me' would be caught as a token.
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(NOTEBOOK_SHARE_READS_PER_MINUTE))
  @Get('with-me')
  @ApiOperation({
    summary:
      'Lessons other people shared with the current user (any request state).',
  })
  listSharedWithMe(@CurrentUser() user: AuthenticatedUser) {
    return this.sharedWithMe.list(user.id);
  }

  // OptionalJwtAuthGuard, not JwtAuthGuard: a PUBLIC share still
  // opens without any session (the guard returns user = null and the service
  // ignores it); an AUTHORIZED share needs to know WHO is asking
  // to decide between login_required/not_requested/pending/denied/ok,
  // see NotebookService.getSharedEntry and the SharedEntryResult type.
  //
  // Tighter throttle than the other public endpoints of the app: this
  // has no rate limiting at all coming from auth (login is not guaranteed
  // here), and it is the only surface where "guessing" a token has some
  // value (low, they are UUIDs, but when in doubt an explicit limit is better
  // than relying only on UUID unpredictability).
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle(perMinute(NOTEBOOK_SHARE_READS_PER_MINUTE))
  @Get(':token')
  @ApiOperation({
    summary:
      'Read-only view of a shared notebook entry. PUBLIC shares need nothing else; AUTHORIZED shares return a status instead of the content until the caller is logged in and approved.',
  })
  @ApiParam({ name: 'token', example: 'a1b2c3d4-...' })
  getSharedEntry(
    @CurrentUser() user: AuthenticatedUser | null,
    @Param('token') token: string,
    @Req() req: Request,
  ) {
    return this.notebookService.getSharedEntry(token, user?.id ?? null, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });
  }

  // Unlike the route above, this one really requires a session: requesting access to
  // an AUTHORIZED share only makes sense for someone identifiable, the
  // owner needs to know WHOM they are giving access to. @UseGuards here, not
  // on the class, because only this route has that requirement.
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(NOTEBOOK_SHARE_ACCESS_REQUESTS_PER_MINUTE))
  @Post(':token/request-access')
  @ApiOperation({
    summary: 'Request access to an AUTHORIZED share. Idempotent.',
  })
  @ApiParam({ name: 'token', example: 'a1b2c3d4-...' })
  requestAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
  ) {
    return this.notebookService.requestAccess(user.id, token);
  }

  // Edit through a share: CO_OWNER applies immediately, EDITOR creates a proposal
  // for the owner to approve, VIEWER gets 403. Requires a session (the role belongs to a
  // specific person).
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(NOTEBOOK_SHARE_EDITS_PER_MINUTE))
  @Post(':token/edit')
  @ApiOperation({
    summary:
      'Edit a shared entry (co-owner) or propose changes for the owner to approve (editor).',
  })
  @ApiParam({ name: 'token', example: 'a1b2c3d4-...' })
  editShared(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
    @Body() dto: SharedEditDto,
  ) {
    return this.collabService.editShared(user.id, token, dto);
  }
}
