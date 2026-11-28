import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  ATTACHMENT_MAX_SIZE_BYTES,
  singleFileUpload,
} from '../common/upload-limits';
import { ClassGroupsService } from './class-groups.service';
import { ClassGroupNotesService } from './class-group-notes.service';
import { ClassGroupFilesService } from './class-group-files.service';
import { ClassGroupAnnouncementsService } from './class-group-announcements.service';
import { ClassGroupLinkedAreasService } from './class-group-linked-areas.service';
import { ClassGroupScheduleService } from './class-group-schedule.service';
import { ClassGroupProgramsService } from './class-group-programs.service';
import { ClassGroupPacksService } from './class-group-packs.service';
import { ClassGroupInvitesService } from './class-group-invites.service';
import { ClassGroupDeadlinesService } from './class-group-deadlines.service';
import {
  InviteToClassGroupDto,
  CreateAnnouncementDto,
  CreateClassGroupDto,
  CreateClassGroupNoteDto,
  JoinClassGroupDto,
  LinkAreaDto,
  ShareClassGroupScheduleDto,
  ShareProgramDto,
  CreateClassGroupDeadlineDto,
  UpdateClassGroupDeadlineDto,
  AdoptClassGroupDeadlineDto,
  CopyClassGroupSubjectDto,
  SaveClassGroupNoteDto,
  SearchClassGroupNotesQueryDto,
  SharePackDto,
  TransferRepresentativeDto,
  UpdateClassGroupDto,
} from './dto/class-group.dto';
import {
  JOIN_PER_MINUTE,
  CLASS_GROUP_NOTE_SAVES_PER_MINUTE,
  CLASS_GROUP_UPLOADS_PER_MINUTE,
  CLASS_GROUP_WRITES_PER_MINUTE,
} from './class-groups.constants';

// All routes require a session; class group membership is checked in each
// service (ClassGroupAccessService), never only here.
@ApiTags('ClassGroups')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('classes')
export class ClassGroupsController {
  constructor(
    private readonly classGroups: ClassGroupsService,
    private readonly notes: ClassGroupNotesService,
    private readonly files: ClassGroupFilesService,
    private readonly announcements: ClassGroupAnnouncementsService,
    private readonly linkedAreas: ClassGroupLinkedAreasService,
    private readonly schedule: ClassGroupScheduleService,
    private readonly programs: ClassGroupProgramsService,
    private readonly packs: ClassGroupPacksService,
    private readonly invites: ClassGroupInvitesService,
    private readonly deadlines: ClassGroupDeadlinesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Classes you belong to, with your role in each.' })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.classGroups.listMine(user.id);
  }

  @Post()
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Creates a class. You become its class representative.',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateClassGroupDto,
  ) {
    return this.classGroups.create(user.id, dto);
  }

  // Literal routes before the routes with :id.
  @Get('search')
  @ApiOperation({
    summary:
      'Searches the notes of every class you belong to (title and text).',
  })
  searchNotes(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SearchClassGroupNotesQueryDto,
  ) {
    return this.notes.search(user.id, query.q);
  }

  @Post('join')
  @Throttle(perMinute(JOIN_PER_MINUTE))
  @ApiOperation({ summary: 'Joins a class with its invite code.' })
  join(@CurrentUser() user: AuthenticatedUser, @Body() dto: JoinClassGroupDto) {
    return this.classGroups.join(user.id, dto.code);
  }

  // Direct invites: literal routes before ':id'.
  @Get('invites')
  @ApiOperation({ summary: 'Your pending class invites.' })
  listInvites(@CurrentUser() user: AuthenticatedUser) {
    return this.invites.listMine(user.id);
  }

  @Post('invites/:inviteId/accept')
  @Throttle(perMinute(JOIN_PER_MINUTE))
  @ApiOperation({ summary: 'Accepts a class invite and joins the class.' })
  acceptInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ) {
    return this.invites.accept(user.id, inviteId);
  }

  @Delete('invites/:inviteId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @HttpCode(204)
  @ApiOperation({ summary: 'Declines a class invite.' })
  declineInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ) {
    return this.invites.decline(user.id, inviteId);
  }

  @Post(':id/invites')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Invites a friend to the class (members). Admins can invite any account by email.',
  })
  invite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InviteToClassGroupDto,
  ) {
    return this.invites.invite({ id: user.id, role: user.role }, id, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Class details and members (members only).' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.classGroups.get(user.id, id);
  }

  @Patch(':id')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Renames the class or changes its settings (class representative).',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClassGroupDto,
  ) {
    return this.classGroups.update(user.id, id, dto);
  }

  @Delete(':id')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Deletes the class with all its content (class representative).',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.classGroups.remove(user.id, id);
  }

  @Post(':id/invite-code')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Replaces the invite code; the old one stops working (class representative).',
  })
  regenerateInviteCode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.classGroups.regenerateInviteCode(user.id, id);
  }

  @Post(':id/leave')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Leaves the class. The last member leaving deletes it.',
  })
  leave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.classGroups.leave(user.id, id);
  }

  @Delete(':id/members/:userId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Removes a member (class representative).' })
  removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
  ) {
    return this.classGroups.removeMember(user.id, id, targetUserId);
  }

  @Put(':id/representative')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Makes another member the class representative (class representative).',
  })
  transferRepresentative(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferRepresentativeDto,
  ) {
    return this.classGroups.transferRepresentative(user.id, id, dto);
  }

  // Announcements

  @Get(':id/announcements')
  @ApiOperation({ summary: 'Latest announcements (members only).' })
  listAnnouncements(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.announcements.list(user.id, id);
  }

  @Post(':id/announcements')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Posts an announcement and notifies members (class representative).',
  })
  createAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.announcements.create(user.id, id, dto);
  }

  @Delete(':id/announcements/:announcementId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Deletes an announcement (class representative).' })
  removeAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('announcementId', ParseUUIDPipe) announcementId: string,
  ) {
    return this.announcements.remove(user.id, id, announcementId);
  }

  // Class group notes

  @Get(':id/notes')
  @ApiOperation({ summary: 'Class notes, most recently changed first.' })
  listNotes(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notes.list(user.id, id);
  }

  @Post(':id/notes')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Creates a class note.' })
  createNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateClassGroupNoteDto,
  ) {
    return this.notes.create(user.id, id, dto);
  }

  @Get(':id/notes/:noteId')
  @ApiOperation({ summary: 'One class note with its text.' })
  getNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ) {
    return this.notes.get(user.id, id, noteId);
  }

  @Put(':id/notes/:noteId')
  @Throttle(perMinute(CLASS_GROUP_NOTE_SAVES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Saves a class note. 409 with the latest note when baseVersion is out of date.',
  })
  saveNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() dto: SaveClassGroupNoteDto,
  ) {
    return this.notes.save(user.id, id, noteId, dto);
  }

  @Delete(':id/notes/:noteId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Deletes a class note (class representative or author).',
  })
  removeNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ) {
    return this.notes.remove(user.id, id, noteId);
  }

  // Files

  @Get(':id/files')
  @ApiOperation({ summary: 'Class files with short-lived download URLs.' })
  listFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.files.list(user.id, id);
  }

  @Post(':id/files')
  @Throttle(perMinute(CLASS_GROUP_UPLOADS_PER_MINUTE))
  @UseInterceptors(singleFileUpload('file', ATTACHMENT_MAX_SIZE_BYTES))
  @ApiOperation({
    summary: 'Uploads a file (same types and size as notebook files).',
  })
  uploadFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException(
        'No file was sent (field name must be "file").',
      );
    }
    return this.files.upload(user.id, id, file);
  }

  @Delete(':id/files/:fileId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Deletes a file (class representative or uploader).',
  })
  removeFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.remove(user.id, id, fileId);
  }

  // Task packs shared with the class group

  @Get(':id/packs')
  @ApiOperation({ summary: 'Task packs shared with the class.' })
  listPacks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.packs.list(user.id, id);
  }

  @Post(':id/packs')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Shares one of your task packs with the class. Members import it like any pack link.',
  })
  sharePack(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SharePackDto,
  ) {
    return this.packs.share(user.id, id, dto.packId);
  }

  @Delete(':id/packs/:linkId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Removes a pack from the class (who shared it or the class representative). The pack itself is kept.',
  })
  unsharePack(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.packs.unshare(user.id, id, linkId);
  }

  // Class group deadlines (midterm tests, assignments) each one adds to their tasks

  @Get(':id/deadlines')
  @ApiOperation({ summary: 'Upcoming class deadlines.' })
  listDeadlines(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.deadlines.list(user.id, id);
  }

  @Post(':id/deadlines')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Adds a class deadline (any member).' })
  createDeadline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateClassGroupDeadlineDto,
  ) {
    return this.deadlines.create(user.id, id, dto);
  }

  @Patch(':id/deadlines/:deadlineId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Edits a deadline (who added it or the rep). Updates every linked task.',
  })
  updateDeadline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deadlineId', ParseUUIDPipe) deadlineId: string,
    @Body() dto: UpdateClassGroupDeadlineDto,
  ) {
    return this.deadlines.update(user.id, id, deadlineId, dto);
  }

  @Delete(':id/deadlines/:deadlineId')
  @HttpCode(204)
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Removes a deadline. Tasks already added stay with each member.',
  })
  removeDeadline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deadlineId', ParseUUIDPipe) deadlineId: string,
  ) {
    return this.deadlines.remove(user.id, id, deadlineId);
  }

  @Post(':id/deadlines/:deadlineId/adopt')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Adds a class deadline to your own tasks.' })
  adoptDeadline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deadlineId', ParseUUIDPipe) deadlineId: string,
    @Body() dto: AdoptClassGroupDeadlineDto,
  ) {
    return this.deadlines.adopt(user.id, id, deadlineId, dto);
  }

  // Shared degree (Grades structure, without grades)

  @Get(':id/programs')
  @ApiOperation({ summary: 'Degree programs shared with the class.' })
  listPrograms(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.programs.list(user.id, id);
  }

  @Post(':id/programs')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Shares a copy of one of your programs (periods, courses, weights; never grades).',
  })
  shareProgram(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareProgramDto,
  ) {
    return this.programs.share(user.id, id, dto.programId);
  }

  @Delete(':id/programs/:linkId')
  @HttpCode(204)
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Stops sharing a program (who shared it or the rep).',
  })
  removeProgram(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.programs.remove(user.id, id, linkId);
  }

  @Post(':id/programs/:linkId/import')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Copies a shared program into your own Grades.' })
  importProgram(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.programs.import(user.id, id, linkId);
  }

  // Shared timetable (each member chooses; off by default)

  @Get(':id/schedule')
  @ApiOperation({
    summary: 'Classes of the next 2 weeks shared by members who opted in.',
  })
  getSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.schedule.get(user.id, id);
  }

  @Patch(':id/schedule/sharing')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Turns sharing your timetable with the class on/off.',
  })
  setScheduleSharing(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareClassGroupScheduleDto,
  ) {
    return this.schedule.setSharing(user.id, id, dto.share);
  }

  @Post(':id/schedule/copy')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Copies the next classes of one shared subject into your schedule.',
  })
  copyScheduleSubject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CopyClassGroupSubjectDto,
  ) {
    return this.schedule.copySubject(user.id, id, dto.subject);
  }

  // Notebook courses published by members

  @Get(':id/linked-areas')
  @ApiOperation({ summary: 'Notebook subjects members shared with the class.' })
  listLinkedAreas(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.linkedAreas.list(user.id, id);
  }

  @Post(':id/linked-areas')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary:
      'Shares one of your notebook subjects with the class (read only, private entries stay hidden).',
  })
  linkArea(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkAreaDto,
  ) {
    return this.linkedAreas.link(user.id, id, dto.areaId);
  }

  @Delete(':id/linked-areas/:linkId')
  @Throttle(perMinute(CLASS_GROUP_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Stops sharing a subject (its owner or the class representative).',
  })
  unlinkArea(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.linkedAreas.unlink(user.id, id, linkId);
  }

  @Get(':id/linked-areas/:linkId/entries')
  @ApiOperation({ summary: 'Entries of a shared subject, newest first.' })
  listLinkedEntries(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.linkedAreas.listEntries(user.id, id, linkId);
  }

  @Get(':id/linked-areas/:linkId/entries/:entryId')
  @ApiOperation({ summary: 'One entry of a shared subject (read only).' })
  getLinkedEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    return this.linkedAreas.getEntry(user.id, id, linkId, entryId);
  }
}
