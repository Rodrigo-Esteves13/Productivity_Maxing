import {
  ATTACHMENT_MAX_SIZE_BYTES,
  NOTEBOOK_PHOTO_MAX_SIZE_BYTES,
  UPLOADS_PER_MINUTE,
  singleFileUpload,
} from '../common/upload-limits';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  RESULT_TRUNCATED_HEADER,
  type ListMeta,
} from '../common/pagination.util';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import 'multer';
import { NotebookService } from './notebook.service';
import { ListAreaEntriesQueryDto } from './dto/list-area-entries-query.dto';
import { SearchNotebookQueryDto } from './dto/search-notebook-query.dto';
import {
  CreateNotebookEntryDto,
  UpdateNotebookEntryDto,
} from './dto/upsert-notebook-entry.dto';
import { MoveNotebookEntryDto } from './dto/move-notebook-entry.dto';
import { UpsertScheduleLinkDto } from './dto/upsert-schedule-link.dto';
import { UpdateShareVisibilityDto } from './dto/update-share-visibility.dto';
import { DecideAccessRequestDto } from './dto/decide-access-request.dto';
import { DecideProposalDto } from './dto/decide-proposal.dto';
import { NotebookCollabService } from './notebook-collab.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  NOTEBOOK_ACCESS_DECISIONS_PER_MINUTE,
  NOTEBOOK_MOVES_PER_MINUTE,
  NOTEBOOK_SEARCHES_PER_MINUTE,
} from './notebook.constants';

@ApiTags('Notebook')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notebook')
export class NotebookController {
  constructor(
    private readonly notebookService: NotebookService,
    private readonly collabService: NotebookCollabService,
  ) {}

  // Full content of all entries: the frontend only requests it to
  // export the course (the list uses entry-summaries). Tabs with the old
  // frontend still use it for the list.
  @Get('entries')
  @ApiOperation({
    summary: 'Lists notebook entries for an area, newest first.',
  })
  @ApiQuery({ name: 'areaId', required: true })
  // limit/cursor/paginated optional (see common/pagination.util.ts).
  async findAllForArea(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListAreaEntriesQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta: ListMeta = {};
    const result = await this.notebookService.findAllForArea(
      user.id,
      query.areaId,
      query,
      meta,
    );
    if (meta.truncated) res.setHeader(RESULT_TRUNCATED_HEADER, 'true');
    return result;
  }

  // Own path (and not entries/summary) so it never collides with
  // entries/:id, which only accepts UUIDs.
  @Get('entry-summaries')
  @ApiOperation({
    summary:
      'Lists notebook entries for an area without their content (title, date, text preview, photo and file counts), newest first.',
  })
  @ApiQuery({ name: 'areaId', required: true })
  async listSummaries(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListAreaEntriesQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta: ListMeta = {};
    const result = await this.notebookService.listSummariesForArea(
      user.id,
      query.areaId,
      query,
      meta,
    );
    if (meta.truncated) res.setHeader(RESULT_TRUNCATED_HEADER, 'true');
    return result;
  }

  // Cheap (no signed URLs): the editor open on another device/tab
  // asks this from time to time and only fetches the full entry when
  // a photo or attachment appeared or disappeared.
  @Get('entries/:id/media-ids')
  mediaIds(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.mediaIds(user.id, id);
  }

  @Get('entries/:id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.findOne(user.id, id);
  }

  @Post('entries')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateNotebookEntryDto,
  ) {
    return this.notebookService.create(user.id, dto);
  }

  @Patch('entries/:id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotebookEntryDto,
  ) {
    return this.notebookService.update(user.id, id, dto);
  }

  @Patch('entries/:id/area')
  @Throttle(perMinute(NOTEBOOK_MOVES_PER_MINUTE))
  @ApiOperation({
    summary: 'Moves one of your entries to another course (files go with it).',
  })
  move(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveNotebookEntryDto,
  ) {
    return this.notebookService.move(user.id, id, dto.areaId);
  }

  @Post('entries/:id/restore')
  @ApiOperation({ summary: 'Undo of delete.' })
  restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.restore(user.id, id);
  }

  @Delete('entries/:id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.remove(user.id, id);
  }

  // - Sharing (public read-only link) ----------------------------------
  // The endpoint that consumes the token (GET /notebook/shared/:token) does NOT live
  // here: it is in the separate NotebookShareController, because this whole
  // class has @UseGuards(JwtAuthGuard) and a share link is, by
  // definition, for someone with no session at all.
  @Get('entries/:id/share')
  @ApiOperation({
    summary: 'Whether this entry currently has an active share link.',
  })
  getShareStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.getShareStatus(user.id, id);
  }

  @Post('entries/:id/share')
  @ApiOperation({
    summary:
      'Creates (or returns the existing) read-only share link for this entry.',
  })
  createShare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.createShare(user.id, id);
  }

  @Delete('entries/:id/share')
  @ApiOperation({
    summary:
      'Stops sharing this entry - the previous link stops working immediately.',
  })
  revokeShare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.revokeShare(user.id, id);
  }

  @Patch('entries/:id/share/visibility')
  @ApiOperation({
    summary:
      'Switches an existing share between PUBLIC (link only) and AUTHORIZED (login + owner approval required), without changing the token.',
  })
  updateShareVisibility(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShareVisibilityDto,
  ) {
    return this.notebookService.updateShareVisibility(
      user.id,
      id,
      dto.visibility,
    );
  }

  @Get('entries/:id/share/visits')
  @ApiOperation({
    summary: 'Who opened your share link and how many times (owner only).',
  })
  getShareVisits(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.getShareVisits(user.id, id);
  }

  // Only makes sense when visibility = AUTHORIZED, but returns an empty list
  // (not 400) in other cases: the panel in NotebookEntryShare.tsx can
  // request this freely whenever it is open.
  @Get('entries/:id/share/requests')
  @ApiOperation({
    summary: "Pending/decided access requests for this entry's share link.",
  })
  listAccessRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notebookService.listAccessRequests(user.id, id);
  }

  @Patch('entries/:id/share/requests/:requestId')
  @Throttle(perMinute(NOTEBOOK_ACCESS_DECISIONS_PER_MINUTE))
  @ApiOperation({ summary: 'Approve or deny a pending access request.' })
  decideAccessRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() dto: DecideAccessRequestDto,
  ) {
    return this.notebookService.decideAccessRequest(
      user.id,
      id,
      requestId,
      dto.decision,
      dto.role,
    );
  }

  @Get('entries/:id/share/proposals')
  @ApiOperation({
    summary: 'Changes proposed by editors, waiting for your approval.',
  })
  listProposals(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.collabService.listProposals(user.id, id);
  }

  @Patch('entries/:id/share/proposals/:proposalId')
  @ApiOperation({
    summary: 'Approve (applies the changes) or reject an editor proposal.',
  })
  decideProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @Body() dto: DecideProposalDto,
  ) {
    return this.collabService.decideProposal(
      user.id,
      id,
      proposalId,
      dto.decision,
    );
  }

  // Same multer limits/mitigation as the avatar upload (see
  // AuthController.uploadAvatar): 1 file, 0 extra fields, nesting depth
  // zero.
  // Dedicated @Throttle (security audit finding): without it, a file
  // upload only had the global ThrottlerModule limit, unlike
  // the auth endpoints. An endpoint expensive in storage I/O deserves the
  // same treatment.
  @Throttle(perMinute(UPLOADS_PER_MINUTE))
  @Post('entries/:id/photos')
  @UseInterceptors(singleFileUpload('photo', NOTEBOOK_PHOTO_MAX_SIZE_BYTES))
  addPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException(
        'No file was sent (field name must be "photo").',
      );
    }
    return this.notebookService.addPhoto(user.id, id, file);
  }

  @Delete('entries/:id/photos/:photoId')
  removePhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.notebookService.removePhoto(user.id, id, photoId);
  }

  // Same multer mitigation as addPhoto above; larger limit (documents/
  // code weigh more than a compressed photo) and notebookService
  // itself validates the real file type by magic bytes
  // (or, for plain text, by the absence of binary bytes) before
  // accepting, see ATTACHMENT_BINARY_MIME_TO_EXT/ATTACHMENT_TEXT_EXTENSIONS
  // in attachment-validation.util.ts.
  @Throttle(perMinute(UPLOADS_PER_MINUTE))
  @Post('entries/:id/attachments')
  @UseInterceptors(singleFileUpload('file', ATTACHMENT_MAX_SIZE_BYTES))
  addAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException(
        'No file was sent (field name must be "file").',
      );
    }
    return this.notebookService.addAttachment(user.id, id, file);
  }

  @Delete('entries/:id/attachments/:attachmentId')
  removeAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.notebookService.removeAttachment(user.id, id, attachmentId);
  }

  @Get('schedule-links')
  @ApiQuery({ name: 'areaId', required: true })
  findScheduleLink(
    @CurrentUser() user: AuthenticatedUser,
    @Query('areaId', ParseUUIDPipe) areaId: string,
  ) {
    return this.notebookService.findScheduleLink(user.id, areaId);
  }

  @Post('schedule-links')
  @ApiOperation({
    summary:
      'Links a schedule subject string (as it appears in the imported .ics) to an Area.',
  })
  upsertScheduleLink(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertScheduleLinkDto,
  ) {
    return this.notebookService.upsertScheduleLink(user.id, dto);
  }

  @Delete('schedule-links/:areaId')
  removeScheduleLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('areaId', ParseUUIDPipe) areaId: string,
  ) {
    return this.notebookService.removeScheduleLink(user.id, areaId);
  }

  @Get('detect-class')
  @ApiOperation({
    summary:
      'Returns the ClassOccurrence happening now for this area (if the schedule is linked) and a suggested entry title.',
  })
  @ApiQuery({ name: 'areaId', required: true })
  detectClassNow(
    @CurrentUser() user: AuthenticatedUser,
    @Query('areaId', ParseUUIDPipe) areaId: string,
  ) {
    return this.notebookService.detectClassNow(user.id, areaId);
  }

  @Get('search')
  @Throttle(perMinute(NOTEBOOK_SEARCHES_PER_MINUTE))
  @ApiOperation({
    summary:
      "Free-text search across all of the caller's notebook entries - matches title, content, subject name and formatted date (dd/mm/yyyy).",
  })
  @ApiQuery({ name: 'q', required: true })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SearchNotebookQueryDto,
  ) {
    return this.notebookService.search(user.id, query.q ?? '');
  }
}
