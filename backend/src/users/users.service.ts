import {
  Injectable,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { AccountStatusService } from '../account-status/account-status.service';
import { SessionStateService } from '../account-status/session-state.service';
import { Prisma, Provider, Role, UserStatus } from '@prisma/client';
import { UpdateUserDto } from './dto/update-user.dto';
import { SuspendUserDto, BanUserDto } from './dto/update-user-status.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import {
  listOrPage,
  type ListMeta,
  type Page,
  type CursorArgs,
} from '../common/pagination.util';
import {
  SELF_BAN_MESSAGE,
  SELF_DELETE_MESSAGE,
  SELF_REACTIVATE_MESSAGE,
  SELF_ROLE_CHANGE_MESSAGE,
  SELF_SUSPEND_MESSAGE,
  type AuthProvider,
} from './users.constants';

export type { AuthProvider };

const PROVIDER_MAP: Record<AuthProvider, Provider> = {
  google: Provider.GOOGLE,
  github: Provider.GITHUB,
  discord: Provider.DISCORD,
};

const USER_ADMIN_SELECT = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  createdAt: true,
  status: true,
  suspendedUntil: true,
  statusReason: true,
  statusUpdatedAt: true,
  statusUpdatedBy: { select: { id: true, name: true, email: true } },
  // The admin looks up accounts by friend code (e.g. spam report).
  friendCode: true,
} as const;

type AdminUserRow = Prisma.UserGetPayload<{ select: typeof USER_ADMIN_SELECT }>;

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    // Reused only for account deletion (deleteAccount already handles
    // Supabase Auth + Storage + cascade), avoids duplicating that logic here.
    private authService: AuthService,
    // Ban/suspend cache shared with JwtStrategy, see the
    // comment in AccountStatusService about why it lives in a separate
    // module (avoids an AuthModule <-> UsersModule cycle).
    private accountStatus: AccountStatusService,
    // Cached role and session version: a role change must apply right away.
    private sessionState: SessionStateService,
  ) {}

  // Order by name (no name goes last, by email). The Prisma cursor fails on
  // columns with null, so only the ids are sorted and the page is sliced here.
  private async findUsersByName(
    where: Prisma.UserWhereInput,
    direction: Prisma.SortOrder,
    { take, skip = 0, cursor }: CursorArgs,
  ): Promise<AdminUserRow[]> {
    const ordered = await this.prisma.user.findMany({
      where,
      select: { id: true },
      orderBy: [
        { name: { sort: direction, nulls: 'last' } },
        { email: direction },
        { id: 'asc' },
      ],
    });
    const start = cursor
      ? ordered.findIndex((row) => row.id === cursor.id) + skip
      : skip;
    const ids = ordered.slice(start, start + take).map((row) => row.id);
    const rows = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: USER_ADMIN_SELECT,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /**
   * Admin list with server-side search (q) and optional pagination.
   * Without cursor/paginated/limit it returns the usual array (capped in
   * listOrPage); with cursor or paginated=true it returns { items, nextCursor }.
   */
  findAll(
    query: ListUsersQueryDto = {},
    meta?: ListMeta,
  ): Promise<AdminUserRow[] | Page<AdminUserRow>> {
    const term = query.q?.trim();
    const where: Prisma.UserWhereInput = {
      ...(term
        ? {
            OR: [
              { name: { contains: term, mode: 'insensitive' } },
              { email: { contains: term, mode: 'insensitive' } },
              { friendCode: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    return listOrPage(
      (args) =>
        query.sort === 'name'
          ? this.findUsersByName(where, query.order ?? 'asc', args)
          : this.prisma.user.findMany({
              where,
              select: USER_ADMIN_SELECT,
              // id at the end: stable tiebreaker required by the cursor.
              orderBy: [{ createdAt: query.order ?? 'desc' }, { id: 'asc' }],
              ...args,
            }),
      query,
      {
        cursorExists: async (id) =>
          (await this.prisma.user.findFirst({
            where: { ...where, id },
            select: { id: true },
          })) !== null,
        meta,
      },
    );
  }

  findOne(id: string) {
    // Never return supabaseAuthId (internal id of the credential in Supabase
    // Auth) or any other sensitive field to the client, even to the owner:
    // the frontend has no need to know it.
    return this.prisma.user.findUnique({
      where: { id },
      select: USER_ADMIN_SELECT,
    });
  }

  getProviders(id: string) {
    // accessToken/refreshToken NEVER leave the DB in an HTTP response,
    // not even to the account owner: we only expose enough for the UI
    // to show "connected to X since Y".
    return this.prisma.identity.findMany({
      where: { userId: id },
      select: { provider: true, createdAt: true },
    });
  }

  getProviderAccount(id: string, provider: AuthProvider) {
    return this.prisma.identity.findFirst({
      where: { userId: id, provider: PROVIDER_MAP[provider] },
      select: { provider: true, createdAt: true },
    });
  }

  /**
   * PATCH /users/:id (ADMIN only, see users.controller for the guard and the
   * self-lockout protection). On purpose it only accepts name/role, see
   * the comment in UpdateUserDto about email being left out.
   */
  async update(adminId: string, id: string, dto: UpdateUserDto) {
    // An admin does not demote themselves: it could leave the platform
    // without any active admin.
    if (adminId === id && dto.role !== undefined && dto.role !== Role.ADMIN) {
      throw new ForbiddenException(SELF_ROLE_CHANGE_MESSAGE);
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.role !== undefined ? { role: dto.role } : {}),
      },
      select: USER_ADMIN_SELECT,
    });
    // Demoting (or promoting) takes effect on the user's next
    // request, instead of waiting for their token to expire.
    if (dto.role !== undefined) this.sessionState.invalidate(id);
    return updated;
  }

  /**
   * Temporary suspension (always with an end date), ADMIN only, the
   * self-action guard is in the controller (same pattern as update/remove).
   * `upsert`-like: reapplying suspendUser to an already suspended account only
   * updates the date/reason, it does not stack suspensions.
   */
  async suspendUser(adminId: string, userId: string, dto: SuspendUserDto) {
    if (adminId === userId) {
      throw new ForbiddenException(SELF_SUSPEND_MESSAGE);
    }
    const until = new Date(dto.until);
    if (Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) {
      throw new ConflictException(
        '`until` must be a valid date in the future.',
      );
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: UserStatus.SUSPENDED,
        suspendedUntil: until,
        statusReason: dto.reason,
        statusUpdatedAt: new Date(),
        statusUpdatedByUserId: adminId,
      },
      select: USER_ADMIN_SELECT,
    });
    this.accountStatus.markBlocked(userId, UserStatus.SUSPENDED, until);
    return updated;
  }

  /** Permanent ban, same access rules as suspendUser. */
  async banUser(adminId: string, userId: string, dto: BanUserDto) {
    if (adminId === userId) {
      throw new ForbiddenException(SELF_BAN_MESSAGE);
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: UserStatus.BANNED,
        suspendedUntil: null,
        statusReason: dto.reason,
        statusUpdatedAt: new Date(),
        statusUpdatedByUserId: adminId,
      },
      select: USER_ADMIN_SELECT,
    });
    this.accountStatus.markBlocked(userId, UserStatus.BANNED, null);
    return updated;
  }

  /** Lifts a ban or ends a suspension early. */
  // The fields that "reactivate" changes. Single source: reactivateUser() and
  // appeal approval (AppealsService, inside a transaction) use the
  // same definition, so they never diverge.
  buildReactivationData(adminId: string): Prisma.UserUpdateInput {
    return {
      status: UserStatus.ACTIVE,
      suspendedUntil: null,
      statusReason: null,
      statusUpdatedAt: new Date(),
      statusUpdatedBy: { connect: { id: adminId } },
    };
  }

  async reactivateUser(adminId: string, userId: string) {
    if (adminId === userId) {
      throw new ForbiddenException(SELF_REACTIVATE_MESSAGE);
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: this.buildReactivationData(adminId),
      select: USER_ADMIN_SELECT,
    });
    this.accountStatus.clearBlocked(userId);
    return updated;
  }

  /**
   * DELETE /users/:id (ADMIN only). Reuses AuthService.deleteAccount,
   * already used by DELETE /auth/me, same cleanup logic (Supabase Auth,
   * avatar in Storage, cascade of Task/Identity/ApiKey), only deleting
   * another person's account instead of one's own.
   */
  async remove(adminId: string, id: string): Promise<void> {
    // To delete one's own account there is DELETE /auth/me, which clears the session.
    if (adminId === id) throw new ForbiddenException(SELF_DELETE_MESSAGE);
    await this.authService.deleteAccount(id);
  }

  /**
   * "Data portability" export (GDPR / Privacy Policy): everything the
   * platform stores about this user, in a single JSON. Used both
   * by the user (self, from the Profile) and by an ADMIN at the user's
   * request, never includes plaintext OAuth tokens or the API Key hash,
   * only enough metadata for the person to understand what exists.
   *
   * Before this version, everything the person wrote in the Notebook was
   * missing (notes, drawings, tables, useful links, names of attached files)
   * as well as the rest of the academic data (Areas, Programs, StudySessions):
   * the "portability" export was not, in fact, everything that existed about
   * the user. The files themselves (photos/attachments) are still left out of
   * the JSON on purpose (embedding base64 binaries here made no sense); only the
   * file names/metadata are included, so the person knows what exists.
   */
  async exportUserData(id: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
        createdAt: true,
        // Settings stored in the profile (E-09). Never secrets (2FA,
        // feed/session tokens, supabaseAuthId).
        status: true,
        suspendedUntil: true,
        statusReason: true,
        emailVerifiedAt: true,
        friendCode: true,
        activeProgramId: true,
        activePeriodId: true,
        commuteMinutes: true,
        commuteMode: true,
        homeAddress: true,
        campusAddress: true,
        quietHoursStart: true,
        quietHoursEnd: true,
        dailyStudyLimitMinutes: true,
        deadlineEmailReminders: true,
        deadlinePushReminders: true,
        mutedPushKinds: true,
        spacedReviewsEnabled: true,
        notesPrivateByDefault: true,
        twoFactorEnabledAt: true,
        medicationDisclaimerVersion: true,
        medicationDisclaimerAcceptedAt: true,
        allowEmailFriendRequests: true,
      },
    });

    // E-09: the rest of what this person created or configured. Secrets
    // left out (share tokens, push keys, pack codes only those the person
    // already sees in the app).
    const [
      workShifts,
      commitments,
      classOccurrences,
      gradeComponents,
      taskPacks,
      friendships,
      blocks,
      notesViewGrants,
      notebookShares,
      feedback,
      appeals,
      agentConfig,
      pushSubscriptions,
      ownedAreas,
      travelTimes,
      scheduleExceptions,
    ] = await Promise.all([
      this.prisma.workShift.findMany({ where: { userId: id } }),
      this.prisma.commitment.findMany({ where: { userId: id } }),
      this.prisma.classOccurrence.findMany({ where: { userId: id } }),
      this.prisma.gradeComponent.findMany({
        where: { userId: id },
        include: { entries: true },
      }),
      this.prisma.taskPack.findMany({
        where: { ownerId: id },
        include: { items: true },
      }),
      this.prisma.friendship.findMany({
        where: { OR: [{ requesterId: id }, { addresseeId: id }] },
      }),
      this.prisma.userBlock.findMany({ where: { blockerId: id } }),
      this.prisma.notebookViewGrant.findMany({
        where: { OR: [{ ownerId: id }, { viewerId: id }] },
      }),
      this.prisma.notebookShare.findMany({
        where: { createdByUserId: id },
        select: {
          id: true,
          notebookEntryId: true,
          visibility: true,
          createdAt: true,
        },
      }),
      this.prisma.feedback.findMany({ where: { userId: id } }),
      this.prisma.userAppeal.findMany({
        where: { userId: id },
        select: {
          id: true,
          statusAtSubmission: true,
          reasonAtSubmission: true,
          message: true,
          createdAt: true,
          resolution: true,
          resolutionNote: true,
          resolvedAt: true,
        },
      }),
      this.prisma.agentConfig.findUnique({ where: { userId: id } }),
      this.prisma.pushSubscription.findMany({
        where: { userId: id },
        select: { id: true, lang: true, createdAt: true },
      }),
      this.prisma.area.findMany({ where: { ownerId: id } }),
      this.prisma.travelTime.findMany({ where: { userId: id } }),
      this.prisma.scheduleException.findMany({ where: { userId: id } }),
    ]);

    const [
      tasks,
      identities,
      apiKeys,
      academicPrograms,
      studySessions,
      notebookEntries,
      moodLogs,
      medications,
      medicationIntakes,
      bloodDonations,
      personalNotes,
      flashcards,
      financeSettings,
      financeEntries,
      financeGoals,
      classGroupInvites,
      pads,
      classGroupMemberships,
      classGroupNotes,
      classGroupFiles,
      classGroupAnnouncements,
      classGroupSharedSubjects,
      classGroupSharedPacks,
    ] = await Promise.all([
      // subtasks and attachments (metadata only, without the bucket path) go
      // inside each task in the export.
      // deletedAt: undefined opts out of the soft delete filter: rows waiting
      // for the purge are still the user's data.
      this.prisma.task.findMany({
        where: { userId: id, deletedAt: undefined },
        include: {
          subtasks: true,
          attachments: {
            select: {
              id: true,
              originalFileName: true,
              extension: true,
              sizeBytes: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.identity.findMany({
        where: { userId: id },
        select: { provider: true, createdAt: true },
      }),
      this.prisma.apiKey.findMany({
        where: { userId: id },
        select: {
          id: true,
          name: true,
          scope: true,
          createdAt: true,
          lastUsed: true,
        },
      }),
      this.prisma.academicProgram.findMany({
        where: { userId: id },
        include: { periods: true },
      }),
      this.prisma.studySession.findMany({ where: { userId: id } }),
      this.prisma.notebookEntry.findMany({
        where: { userId: id, deletedAt: undefined },
        include: {
          photos: { select: { id: true, position: true, createdAt: true } },
          attachments: {
            select: {
              id: true,
              originalFileName: true,
              extension: true,
              sizeBytes: true,
              createdAt: true,
            },
          },
        },
      }),
      // Wellbeing (health data): also belongs to the user, included in the export.
      this.prisma.moodLog.findMany({ where: { userId: id } }),
      this.prisma.medication.findMany({
        where: { userId: id },
        include: { doses: true },
      }),
      // "As needed" intakes and alcohol records.
      this.prisma.medicationIntake.findMany({ where: { userId: id } }),
      this.prisma.bloodDonation.findMany({ where: { userId: id } }),
      this.prisma.personalNote.findMany({ where: { userId: id } }),
      this.prisma.flashcard.findMany({ where: { userId: id } }),
      this.prisma.financeSettings.findUnique({ where: { userId: id } }),
      this.prisma.financeEntry.findMany({ where: { userId: id } }),
      this.prisma.financeGoal.findMany({ where: { userId: id } }),
      // Pending direct invites received (classGroup and who invited).
      this.prisma.classGroupInvite.findMany({
        where: { userId: id },
        select: {
          createdAt: true,
          classGroup: { select: { id: true, name: true } },
          invitedBy: { select: { name: true } },
        },
      }),
      // Pads and classGroups: what this person wrote or sent. Only the pads they
      // saved last (a pad has no owner; the text belongs to whoever writes it).
      this.prisma.pad.findMany({
        where: { updatedById: id },
        select: { slug: true, content: true, updatedAt: true },
      }),
      this.prisma.classGroupMember.findMany({
        where: { userId: id },
        select: {
          role: true,
          joinedAt: true,
          classGroup: { select: { id: true, name: true } },
        },
      }),
      this.prisma.classGroupNote.findMany({
        where: { createdById: id },
        select: {
          id: true,
          classGroupId: true,
          title: true,
          content: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.classGroupFile.findMany({
        where: { uploadedById: id },
        select: {
          id: true,
          classGroupId: true,
          originalFileName: true,
          extension: true,
          sizeBytes: true,
          createdAt: true,
        },
      }),
      this.prisma.classGroupAnnouncement.findMany({
        where: { authorId: id },
        select: {
          id: true,
          classGroupId: true,
          title: true,
          body: true,
          createdAt: true,
        },
      }),
      this.prisma.classGroupLinkedArea.findMany({
        where: { userId: id },
        select: { classGroupId: true, areaId: true, createdAt: true },
      }),
      this.prisma.classGroupPack.findMany({
        where: { sharedById: id },
        select: { classGroupId: true, packId: true, createdAt: true },
      }),
    ]);

    // N45: teacher names the person noted down (private, theirs only) and N46:
    // the passing rules they saved (per program or per course). N48:
    // the personal teacher and course ratings.
    const [areaTeacherNotes, areaRatings, approvalRuleSets] = await Promise.all(
      [
        this.prisma.areaTeacherNote.findMany({
          where: { userId: id },
          select: {
            areaId: true,
            teacherName: true,
            autoFromSchedule: true,
            updatedAt: true,
          },
        }),
        this.prisma.areaRating.findMany({
          where: { userId: id },
          select: {
            areaId: true,
            teacherRating: true,
            courseLiking: true,
            updatedAt: true,
          },
        }),
        this.prisma.approvalRuleSet.findMany({
          where: { userId: id },
          select: {
            programId: true,
            areaId: true,
            presetKey: true,
            scaleMin: true,
            scaleMax: true,
            passMark: true,
            rounding: true,
            componentMinGrade: true,
            secondThreshold: true,
            maxBelowSecondThreshold: true,
            customRules: true,
            hasExamTrack: true,
            hasResitTrack: true,
            updatedAt: true,
          },
        }),
      ],
    );

    // Area is a global catalog (see AreasService.findAll), it has no
    // userId, so it cannot be filtered directly. What matters for the
    // user data export is only the Areas they actually
    // use (via Task/StudySession/NotebookEntry/teacher note/rules),
    // never the whole catalog (which includes other users'
    // courses).
    const usedAreaIds = new Set<string>([
      ...tasks.map((t) => t.areaId),
      ...studySessions
        .map((s) => s.areaId)
        .filter((areaId): areaId is string => areaId !== null),
      ...notebookEntries.map((n) => n.areaId),
      ...areaTeacherNotes.map((n) => n.areaId),
      ...areaRatings.map((r) => r.areaId),
      ...approvalRuleSets
        .map((r) => r.areaId)
        .filter((areaId): areaId is string => areaId !== null),
    ]);
    // + the private Areas the person created (Area.ownerId), even without
    // tasks/sessions/entries.
    for (const area of ownedAreas) usedAreaIds.add(area.id);
    const areas = await this.prisma.area.findMany({
      where: { id: { in: Array.from(usedAreaIds) } },
    });

    return {
      exportedAt: new Date().toISOString(),
      profile: user,
      areaTeacherNotes,
      areaRatings,
      approvalRuleSets,
      tasks,
      linkedProviders: identities,
      apiKeys,
      areas,
      academicPrograms,
      studySessions,
      notebookEntries,
      moodLogs,
      medications,
      medicationIntakes,
      bloodDonations,
      personalNotes,
      flashcards,
      finance: {
        settings: financeSettings,
        entries: financeEntries,
        goals: financeGoals,
      },
      classGroupInvites,
      pads,
      classGroups: {
        memberships: classGroupMemberships,
        notes: classGroupNotes,
        files: classGroupFiles,
        announcements: classGroupAnnouncements,
        sharedSubjects: classGroupSharedSubjects,
        sharedPacks: classGroupSharedPacks,
      },
      workShifts,
      commitments,
      scheduleExceptions,
      classOccurrences,
      gradeComponents,
      travelTimes,
      taskPacks,
      social: { friendships, blocks, notesViewGrants },
      notebookShares,
      feedback,
      appeals,
      agentConfig,
      pushSubscriptions,
    };
  }
}
