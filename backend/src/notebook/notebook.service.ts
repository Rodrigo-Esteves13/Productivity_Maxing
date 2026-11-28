import {
  accessibleAreaWhere,
  assertAreaAccessible,
} from '../areas/area-access';
import { getLisbonNow } from '../common/date-key.util';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { fileTypeFromBuffer } from 'file-type';
import { NotebookEntryType, Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { PushService } from '../push/push.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveShareAccess } from './share-role.util';
import {
  validateAttachmentUpload,
  withDownloadName,
} from './attachment-validation.util';
import { areFriends } from '../social/friendship.util';
import {
  CreateNotebookEntryDto,
  UpdateNotebookEntryDto,
} from './dto/upsert-notebook-entry.dto';
import { UpsertScheduleLinkDto } from './dto/upsert-schedule-link.dto';
import { notebookEntrySharePath } from '../common/app-links.util';
import type { CursorPaginationDto } from '../common/dto/cursor-pagination.dto';
import {
  listOrPage,
  type ListMeta,
  type Page,
} from '../common/pagination.util';
import {
  getNotebookAttachmentsBucket,
  getNotebookBucket,
} from '../config/app.config';
import { NOT_DELETED } from '../prisma/soft-delete';
import { restoreCutoff } from '../soft-delete/soft-delete.constants';

// Dedicated bucket, separate from the avatars one, and NEVER public: these are
// personal class notes and photos, not profile photos. It must
// exist in the Supabase project with "Public bucket" OFF; access is
// always via short lived signed URL (see attachSignedUrls).
const NOTEBOOK_BUCKET = getNotebookBucket();

// Lifetime of the signed URL returned to the frontend: it only needs to
// survive the page load of an entry, it is never
// stored anywhere (neither in the DB nor in the frontend across navigations).
const SIGNED_URL_TTL_SECONDS = 60 * 60;

// textContent characters in the list summary (see listSummariesForArea).
// The frontend strips the markdown and shows at most ~220, so there is margin left.
const SUMMARY_PREVIEW_CHARS = 400;

// Stable code of the 409 for saving over an old version (update and
// editShared). The frontend uses it to show the conflict warning.
export const NOTEBOOK_ENTRY_CONFLICT_CODE = 'NOTEBOOK_ENTRY_CONFLICT';

// Maximum search results (command palette).
export const NOTEBOOK_SEARCH_MAX_RESULTS = 50;
// Query that can only be a partial date (e.g. 03/2026).
const DATE_QUERY_PATTERN = /^[0-9/]+$/;
const formatEntryDate = (date: Date) => date.toLocaleDateString('pt-PT');

export interface NotebookEntrySummary {
  id: string;
  areaId: string;
  title: string;
  entryType: NotebookEntryType;
  classNumber: number | null;
  date: Date;
  preview: string | null;
  photoCount: number;
  attachmentCount: number;
}

export type NotebookSearchResultView = NotebookEntrySummary & {
  area: { id: string; name: string; colorHex: string };
};

// Raw row from the listSummariesForArea select (before becoming a summary).
type SummaryRow = Omit<
  NotebookEntrySummary,
  'preview' | 'photoCount' | 'attachmentCount'
> & {
  textContent: string | null;
  _count: { photos: number; attachments: number };
};

// Paths per createSignedUrls request (see signPaths). A normal notebook
// fits entirely in a single request; the limit only avoids a huge body.
const SIGN_BATCH_SIZE = 500;

export interface SignableEntry {
  photos: { id: string; storagePath: string }[];
  attachments: {
    id: string;
    storagePath: string;
    originalFileName: string;
  }[];
}

// Omit: with `T & {...}` the type of `photos` became the intersection of two
// arrays and `.map` saw the element without `url`.
type WithSignedUrls<T extends SignableEntry> = Omit<
  T,
  'photos' | 'attachments'
> & {
  photos: (T['photos'][number] & { url: string | null })[];
  attachments: (T['attachments'][number] & { url: string | null })[];
};

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

// Bucket separate from the photos one: general files (documents, code),
// not images to show inline. Also never public; access is
// always via signed URL, and always with forced download (see
// addAttachment/attachSignedUrls) so it is never opened inline in the
// browser.
const ATTACHMENT_BUCKET = getNotebookAttachmentsBucket();

const ATTACHMENT_MAX_PER_ENTRY = 10;

// Margin around the start/end of the class in which we still consider it "class
// now" for automatic suggestion purposes: arriving 10 min late or
// still packing up 10 min after it ends should not make the
// suggestion disappear.
const CLASS_MATCH_MARGIN_MINUTES = 15;

// Normalizes for name comparison: no accents, lowercase, no punctuation.
function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "Comunicacao de Dados e Redes III" matches "Comunicação de Dados e Redes III - TP". */
function matchesAreaName(subject: string, areaName: string): boolean {
  const a = normalizeName(subject);
  const b = normalizeName(areaName);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

// A person opening /shared/:token can be in 5 different states,
// see NotebookService.getSharedEntry. The controller returns this as
// is (200 OK whenever the token exists); only a nonexistent or
// removed token still gives 404 (see NotebookShareController), because
// that is a genuine "this link does not exist" error, not one of the normal
// states of an AUTHORIZED share.
export type SharedEntryResult =
  | {
      status: 'ok';
      entry: Record<string, unknown>;
      // Role of whoever opens: only OWNER/CO_OWNER edit directly, EDITOR
      // proposes changes (see NotebookCollabService).
      role: 'OWNER' | 'CO_OWNER' | 'EDITOR' | 'VIEWER';
      hasPendingProposal: boolean;
      context: SharedEntryContext;
    }
  | { status: 'login_required' }
  | { status: 'not_requested' }
  | { status: 'pending' }
  | { status: 'invited'; requestId: string }
  | { status: 'denied' };

/**
 * To navigate from a shared note: the owner sees the note id (for
 * "Open in notebook"); a FRIEND of the owner sees who shared (to go to the page
 * of that friend). A non-friend does not find out who the owner is through here.
 */
export interface SharedEntryContext {
  ownEntryId: string | null;
  owner: {
    userId: string;
    name: string | null;
    avatarUrl: string | null;
  } | null;
}

@Injectable()
export class NotebookService {
  private readonly logger = new Logger(NotebookService.name);
  private readonly storage: ReturnType<typeof createClient>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {
    this.storage = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
  }

  // Official area OR private area of this user (see areas/area-access.ts).
  private assertAreaExists(userId: string, areaId: string): Promise<void> {
    return assertAreaAccessible(this.prisma, userId, areaId);
  }

  private async findOwnedEntryOrThrow(userId: string, id: string) {
    const entry = await this.prisma.notebookEntry.findFirst({
      where: { id, userId },
      include: {
        photos: { orderBy: { position: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!entry)
      throw new NotFoundException(
        `Notebook entry not found or you don't have access.`,
      );
    return entry;
  }

  // Signs several files of a bucket with createSignedUrls: one request to
  // Storage per batch, never one per file. Before, opening a notebook with 40
  // entries and 3 photos each meant 120 HTTP requests to Supabase. Returns
  // storagePath -> URL (no entry in the map = Storage did not sign it).
  private async signPaths(
    bucket: string,
    paths: string[],
  ): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    const unique = [...new Set(paths)];
    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += SIGN_BATCH_SIZE) {
      chunks.push(unique.slice(i, i + SIGN_BATCH_SIZE));
    }
    await Promise.all(
      chunks.map(async (chunk) => {
        const { data, error } = await this.storage.storage
          .from(bucket)
          .createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);
        if (error) {
          this.logger.warn(
            `Could not sign ${chunk.length} URLs in bucket ${bucket}: ${error.message}`,
          );
          return;
        }
        data.forEach((item, index) => {
          const path = item.path ?? chunk[index];
          if (item.signedUrl && path) urls.set(path, item.signedUrl);
        });
      }),
    );
    return urls;
  }

  // Swaps each storagePath for a fresh signed URL: we never persist the
  // URL itself (it expires), only the path in the bucket. Attachments (unlike
  // photos) always request `download` in the signed URL, which forces
  // Content-Disposition: attachment, never opens inline in the browser.
  // Receives several entries at once: at most one request per bucket.
  private async attachSignedUrlsMany<T extends SignableEntry>(
    entries: T[],
  ): Promise<WithSignedUrls<T>[]> {
    const [photoUrls, attachmentUrls] = await Promise.all([
      this.signPaths(
        NOTEBOOK_BUCKET,
        entries.flatMap((entry) => entry.photos.map((p) => p.storagePath)),
      ),
      this.signPaths(
        ATTACHMENT_BUCKET,
        entries.flatMap((entry) => entry.attachments.map((a) => a.storagePath)),
      ),
    ]);
    return entries.map((entry) => ({
      ...entry,
      photos: entry.photos.map((photo) => {
        const url = photoUrls.get(photo.storagePath) ?? null;
        if (!url) {
          this.logger.warn(`Could not sign URL for notebook photo ${photo.id}`);
        }
        return { ...photo, url };
      }),
      attachments: entry.attachments.map((attachment) => {
        const url = attachmentUrls.get(attachment.storagePath) ?? null;
        if (!url) {
          this.logger.warn(
            `Could not sign URL for notebook attachment ${attachment.id}`,
          );
        }
        return {
          ...attachment,
          url: url && withDownloadName(url, attachment.originalFileName),
        };
      }),
    }));
  }

  private async attachSignedUrls<T extends SignableEntry>(
    entry: T,
  ): Promise<WithSignedUrls<T>> {
    const [signed] = await this.attachSignedUrlsMany([entry]);
    return signed;
  }

  async findAllForArea(
    userId: string,
    areaId: string,
  ): Promise<Awaited<ReturnType<NotebookService['attachSignedUrlsMany']>>>;
  async findAllForArea(
    userId: string,
    areaId: string,
    page: CursorPaginationDto,
    meta?: ListMeta,
  ): Promise<
    | Awaited<ReturnType<NotebookService['attachSignedUrlsMany']>>
    | Page<Awaited<ReturnType<NotebookService['attachSignedUrlsMany']>>[number]>
  >;
  async findAllForArea(
    userId: string,
    areaId: string,
    page: CursorPaginationDto = {},
    meta?: ListMeta,
  ): Promise<
    | Awaited<ReturnType<NotebookService['attachSignedUrlsMany']>>
    | Page<Awaited<ReturnType<NotebookService['attachSignedUrlsMany']>>[number]>
  > {
    await this.assertAreaExists(userId, areaId);
    const result = await listOrPage(
      (args) =>
        this.prisma.notebookEntry.findMany({
          where: { userId, areaId },
          include: {
            photos: { orderBy: { position: 'asc' } },
            attachments: { orderBy: { createdAt: 'asc' } },
          },
          orderBy: [{ date: 'desc' }, { id: 'asc' }],
          ...args,
        }),
      page,
      {
        meta,
        cursorExists: async (id) =>
          !!(await this.prisma.notebookEntry.findFirst({
            where: { userId, areaId, id },
            select: { id: true },
          })),
      },
    );
    if (Array.isArray(result)) return this.attachSignedUrlsMany(result);
    return {
      items: await this.attachSignedUrlsMany(result.items),
      nextCursor: result.nextCursor,
    };
  }

  /**
   * The course list in the Notebook: only what the list and the summary show.
   * findAllForArea sent the full content of all entries
   * (drawings, tables and canvas in JSON, ~80 KB in a drawn class) and
   * signed all photos, for the screen to only use title, date, the start of the
   * text and how many photos/files there are. The full entry comes on demand from
   * GET /notebook/entries/:id when it is opened. findAllForArea stays the same
   * so that a tab open with the old frontend keeps saving with
   * the full content.
   */
  async listSummariesForArea(
    userId: string,
    areaId: string,
    page: CursorPaginationDto = {},
    meta?: ListMeta,
  ): Promise<NotebookEntrySummary[] | Page<NotebookEntrySummary>> {
    await this.assertAreaExists(userId, areaId);
    const result = await listOrPage(
      (args) =>
        this.prisma.notebookEntry.findMany({
          where: { userId, areaId },
          select: {
            id: true,
            areaId: true,
            title: true,
            entryType: true,
            classNumber: true,
            date: true,
            textContent: true,
            _count: { select: { photos: true, attachments: true } },
          },
          orderBy: [{ date: 'desc' }, { id: 'asc' }],
          ...args,
        }),
      page,
      {
        meta,
        cursorExists: async (id) =>
          !!(await this.prisma.notebookEntry.findFirst({
            where: { userId, areaId, id },
            select: { id: true },
          })),
      },
    );
    const toSummary = ({
      textContent,
      _count,
      ...rest
    }: SummaryRow): NotebookEntrySummary => ({
      ...rest,
      preview: textContent ? textContent.slice(0, SUMMARY_PREVIEW_CHARS) : null,
      photoCount: _count.photos,
      attachmentCount: _count.attachments,
    });
    if (Array.isArray(result)) return result.map(toSummary);
    return {
      items: result.items.map(toSummary),
      nextCursor: result.nextCursor,
    };
  }

  /** Ids of photos and attachments (in order), owner only. */
  async mediaIds(userId: string, id: string) {
    const entry = await this.prisma.notebookEntry.findFirst({
      where: { id, userId },
      select: {
        photos: { orderBy: { position: 'asc' }, select: { id: true } },
        attachments: { orderBy: { createdAt: 'asc' }, select: { id: true } },
      },
    });
    if (!entry)
      throw new NotFoundException(
        `Notebook entry not found or you don't have access.`,
      );
    return {
      photoIds: entry.photos.map((p) => p.id),
      attachmentIds: entry.attachments.map((a) => a.id),
    };
  }

  async findOne(userId: string, id: string) {
    const entry = await this.findOwnedEntryOrThrow(userId, id);
    return this.attachSignedUrls(entry);
  }

  async create(userId: string, dto: CreateNotebookEntryDto) {
    await this.assertAreaExists(userId, dto.areaId);

    if (dto.classOccurrenceId) {
      // Same ownership logic as periodId in tasks.service.ts: never
      // accept an ID just because the format is valid, always confirm it
      // belongs to this user before linking the FK.
      const occurrence = await this.prisma.classOccurrence.findFirst({
        where: { id: dto.classOccurrenceId, userId },
      });
      if (!occurrence) {
        throw new BadRequestException(
          'That class occurrence does not belong to you.',
        );
      }
    }

    // Initial privacy for friends follows the user preference.
    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { notesPrivateByDefault: true },
    });

    const entry = await this.prisma.notebookEntry.create({
      data: {
        userId,
        privateFromFriends: owner?.notesPrivateByDefault ?? false,
        areaId: dto.areaId,
        classOccurrenceId: dto.classOccurrenceId,
        title: dto.title,
        entryType: dto.entryType,
        classNumber: dto.classNumber,
        textContent: dto.textContent,
        drawingStrokes: dto.drawingStrokes,
        tables: dto.tables,
        canvasShapes: dto.canvasShapes,
        canvasLinks: dto.canvasLinks,
        canvasTexts: dto.canvasTexts,
        usefulLinks: dto.usefulLinks,
        canvasHeight: dto.canvasHeight,
        date: new Date(dto.date),
      } as Prisma.NotebookEntryCreateArgs['data'],
      include: { photos: true, attachments: true },
    });
    if (dto.classOccurrenceId) {
      // Note written in that class = I was there. Only fills attendance
      // not yet marked: a manually marked absence is never overwritten.
      await this.prisma.classOccurrence.updateMany({
        where: { id: dto.classOccurrenceId, userId, attended: null },
        data: { attended: true },
      });
    }
    return this.attachSignedUrls(entry);
  }

  async update(userId: string, id: string, dto: UpdateNotebookEntryDto) {
    await this.findOwnedEntryOrThrow(userId, id);

    const data = {
      title: dto.title,
      entryType: dto.entryType,
      classNumber: dto.classNumber,
      textContent: dto.textContent,
      drawingStrokes: dto.drawingStrokes,
      tables: dto.tables,
      canvasShapes: dto.canvasShapes,
      canvasLinks: dto.canvasLinks,
      canvasTexts: dto.canvasTexts,
      usefulLinks: dto.usefulLinks,
      canvasHeight: dto.canvasHeight,
      privateFromFriends: dto.privateFromFriends,
      date: dto.date ? new Date(dto.date) : undefined,
    };

    // Optimistic concurrency (as in pads): the editor sends the updatedAt of the
    // version it has open. If a co-owner (or another tab) saved
    // meanwhile, nothing is written and the 409 carries the current version for the
    // user to choose, instead of replacing it without warning. Without
    // baseUpdatedAt (old client) it saves as before.
    if (dto.baseUpdatedAt) {
      const { count } = await this.prisma.notebookEntry.updateMany({
        where: { id, userId, updatedAt: new Date(dto.baseUpdatedAt) },
        data: data as Prisma.NotebookEntryUpdateManyMutationInput,
      });
      if (count === 0) {
        throw new ConflictException({
          code: NOTEBOOK_ENTRY_CONFLICT_CODE,
          message: 'This note was changed somewhere else.',
          current: await this.findOne(userId, id),
        });
      }
      return this.findOne(userId, id);
    }

    const entry = await this.prisma.notebookEntry.update({
      where: { id },
      data: data as Prisma.NotebookEntryUpdateArgs['data'],
      include: {
        photos: { orderBy: { position: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    return this.attachSignedUrls(entry);
  }

  /**
   * Moves the entry to another course (official or own). Photos, attachments and
   * shares belong to the entry and go with it. The linked timetable class belonged
   * to the old course, so it is removed. Whoever sees the notes of the target course
   * (NotebookViewGrant) now sees this one, unless it is private.
   */
  async move(userId: string, id: string, areaId: string) {
    const entry = await this.findOwnedEntryOrThrow(userId, id);
    if (entry.areaId === areaId) return this.attachSignedUrls(entry);
    await this.assertAreaExists(userId, areaId);
    const moved = await this.prisma.notebookEntry.update({
      where: { id, userId },
      data: { areaId, classOccurrenceId: null },
      include: {
        photos: { orderBy: { position: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    return this.attachSignedUrls(moved);
  }

  // supabase-js storage does not reject when Storage fails: it resolves
  // { data: null, error }. So the error has to be read from the result,
  // otherwise the failure never reaches the log and the files are orphaned without a trace.
  private removeFromStorageBestEffort(
    bucket: string,
    paths: string[],
    label: string,
  ): void {
    this.storage.storage
      .from(bucket)
      .remove(paths)
      .then(({ error }) => {
        if (error) {
          this.logger.warn(
            `Could not delete notebook ${label} from storage: ${error.message}`,
          );
        }
      })
      .catch((err) =>
        this.logger.warn(
          `Could not delete notebook ${label} from storage: ${err}`,
        ),
      );
  }

  /**
   * Soft delete: photos, attachments, share and proposals stay for "Undo"
   * (SoftDeletePurgeService removes rows and files later). Reads, including
   * share links, ignore the entry meanwhile.
   */
  async remove(userId: string, id: string) {
    const { count } = await this.prisma.notebookEntry.updateMany({
      where: { id, userId },
      data: { deletedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException(
        `Notebook entry not found or you don't have access.`,
      );
    }
    return { deleted: true };
  }

  /** "Undo" of remove. */
  async restore(userId: string, id: string) {
    const { count } = await this.prisma.notebookEntry.updateMany({
      where: { id, userId, deletedAt: { gte: restoreCutoff() } },
      data: { deletedAt: null },
    });
    if (count === 0) {
      throw new NotFoundException('This note can no longer be restored.');
    }
    return this.findOne(userId, id);
  }

  // - Sharing (link for friends, without needing an account, or, in
  // AUTHORIZED mode, with an account AND owner approval) ------------------
  // One row per entry (@unique on notebookEntryId in the schema). "Create
  // share" is an upsert (idempotent: if it already exists, returns the existing one
  // instead of generating a second token and invalidating the previous one without telling
  // whoever already has the old link). "Stop sharing" deletes the row, no soft
  // revoke, the token stops being valid immediately, and cascade also deletes
  // any pending NotebookShareAccessRequest.

  async getShareStatus(userId: string, entryId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const share = await this.prisma.notebookShare.findUnique({
      where: { notebookEntryId: entryId },
    });
    return {
      shared: !!share,
      token: share?.token ?? null,
      visibility: share?.visibility ?? 'PUBLIC',
    };
  }

  async createShare(userId: string, entryId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const share = await this.prisma.notebookShare.upsert({
      where: { notebookEntryId: entryId },
      create: { notebookEntryId: entryId, createdByUserId: userId },
      update: {},
    });
    return { shared: true, token: share.token, visibility: share.visibility };
  }

  async revokeShare(userId: string, entryId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    // deleteMany (not delete) because there is no guarantee that an active share
    // exists: "stop sharing" when there is nothing left to
    // stop should not give 404, it is an equally valid final state.
    await this.prisma.notebookShare.deleteMany({
      where: { notebookEntryId: entryId },
    });
    return { shared: false, token: null, visibility: 'PUBLIC' as const };
  }

  // Switches PUBLIC <-> AUTHORIZED without touching the token: whoever had the link
  // saved keeps using the same one, they just need a session +
  // approval from now on (or stop needing it, if it goes back to
  // PUBLIC). Separate from createShare on purpose: creating the share and
  // changing its mode are distinct actions, and it makes no sense for
  // "createShare({visibility: AUTHORIZED})" to reuse the create upsert
  // above and risk silently overwriting an existing share whose token
  // the owner only wanted to read again.
  async updateShareVisibility(
    userId: string,
    entryId: string,
    visibility: 'PUBLIC' | 'AUTHORIZED',
  ) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const share = await this.prisma.notebookShare.findUnique({
      where: { notebookEntryId: entryId },
    });
    if (!share) {
      throw new NotFoundException(
        'Create a share link before changing who can access it.',
      );
    }
    const updated = await this.prisma.notebookShare.update({
      where: { notebookEntryId: entryId },
      data: { visibility },
    });
    return {
      shared: true,
      token: updated.token,
      visibility: updated.visibility,
    };
  }

  // Called by the OUTSIDE person requesting access to an AUTHORIZED share.
  // It needs a session (see NotebookShareController), but never needs to
  // be the owner of the entry (that is blocked below: the owner already sees everything,
  // requesting access to your own share makes no sense). Upsert instead of a plain
  // create: requesting again after a DENIED goes back to PENDING (gives the
  // person a second chance without the owner having to delete anything by hand);
  // requesting again when already PENDING or APPROVED is idempotent, returns the
  // current state without changing it.
  async requestAccess(requestingUserId: string, token: string) {
    const share = await this.prisma.notebookShare.findUnique({
      where: { token, notebookEntry: NOT_DELETED },
    });
    if (!share) {
      throw new NotFoundException('This share link is invalid or was removed.');
    }
    if (share.visibility !== 'AUTHORIZED') {
      throw new BadRequestException(
        'This share does not require requesting access.',
      );
    }
    if (share.createdByUserId === requestingUserId) {
      throw new BadRequestException('You already own this shared lesson.');
    }

    const existing = await this.prisma.notebookShareAccessRequest.findUnique({
      where: {
        notebookShareId_requestingUserId: {
          notebookShareId: share.id,
          requestingUserId,
        },
      },
    });
    if (existing && existing.status !== 'DENIED') {
      return { status: existing.status };
    }

    const request = await this.prisma.notebookShareAccessRequest.upsert({
      where: {
        notebookShareId_requestingUserId: {
          notebookShareId: share.id,
          requestingUserId,
        },
      },
      create: {
        notebookShareId: share.id,
        requestingUserId,
        status: 'PENDING',
      },
      update: { status: 'PENDING', decidedAt: null },
    });

    // Notifies the owner (push) that there is a new request. Only here, not on
    // repeated requests already PENDING (they return above, no spam).
    const [requester, entry] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: requestingUserId },
        select: { name: true, email: true },
      }),
      this.prisma.notebookEntry.findUnique({
        where: { id: share.notebookEntryId },
        select: { title: true },
      }),
    ]);
    // At most one notification per requester per day (declined and redone, etc.).
    void this.push.notifyUserOnce(
      share.createdByUserId,
      'shareAccessRequested',
      {
        name: requester?.name ?? requester?.email?.split('@')[0] ?? '',
        title: entry?.title ?? '',
        url: notebookEntrySharePath(share.notebookEntryId),
      },
      `shareAccessRequested:${share.id}:${requestingUserId}`,
    );
    return { status: request.status };
  }

  // Owner side: the list of who requested access to this entry, for the
  // approval panel in NotebookEntryShare.tsx. findOwnedEntryOrThrow
  // is the ownership check. With no share yet, returns an
  // empty list instead of 404 (requesting the list before the entry has ever
  // been shared is not an error, it is just "nothing to show yet").
  async listAccessRequests(userId: string, entryId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const share = await this.prisma.notebookShare.findUnique({
      where: { notebookEntryId: entryId },
    });
    if (!share) return [];

    const rows = await this.prisma.notebookShareAccessRequest.findMany({
      where: { notebookShareId: share.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        status: true,
        accessRole: true,
        invitedByOwner: true,
        createdAt: true,
        decidedAt: true,
        requestingUser: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });
    // Invited friends: only the name (the email of friends never leaves the person).
    return rows.map((row) =>
      row.invitedByOwner
        ? { ...row, requestingUser: { ...row.requestingUser, email: '' } }
        : row,
    );
  }

  // Owner side: approves or denies a specific request. requestId AND entryId
  // are both checked together (the where below crosses
  // notebookShare.notebookEntryId with the entryId already confirmed as the
  // owner's), a defense against IDOR: a requestId from ANOTHER entry (of any
  // other owner) is never found through this path, even if
  // someone guesses the UUID.
  async decideAccessRequest(
    userId: string,
    entryId: string,
    requestId: string,
    decision: 'APPROVED' | 'DENIED',
    role?: 'VIEWER' | 'EDITOR' | 'CO_OWNER',
  ) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const request = await this.prisma.notebookShareAccessRequest.findFirst({
      where: { id: requestId, notebookShare: { notebookEntryId: entryId } },
    });
    if (!request) {
      throw new NotFoundException('Access request not found.');
    }
    // A pending invite can only be accepted by the invitee; the owner can
    // cancel it (DELETE .../access/:requestId), never accept it for them.
    if (request.invitedByOwner && request.status === 'PENDING') {
      throw new ConflictException(
        'This is an invitation waiting for the invited person to accept.',
      );
    }

    // Push only when the state changes (toggling APPROVED/DENIED does not resend).
    const statusChanged = request.status !== decision;

    const updated = await this.prisma.notebookShareAccessRequest.update({
      where: { id: requestId },
      data: {
        status: decision,
        decidedAt: new Date(),
        // Without `role` keeps the current role (default VIEWER); denying never
        // changes the role.
        ...(decision === 'APPROVED' && role ? { accessRole: role } : {}),
      },
    });

    // Notifies the requester (push) of the answer, with a direct link to the lesson.
    const shareInfo = statusChanged
      ? await this.prisma.notebookShare.findUnique({
          where: { id: request.notebookShareId },
          select: { token: true, notebookEntry: { select: { title: true } } },
        })
      : null;
    if (shareInfo) {
      void this.push.notifyUser(
        request.requestingUserId,
        decision === 'APPROVED' ? 'shareAccessApproved' : 'shareAccessDenied',
        {
          title: shareInfo.notebookEntry.title,
          url: `/shared/${shareInfo.token}`,
        },
      );
    }
    return {
      id: updated.id,
      status: updated.status,
      accessRole: updated.accessRole,
    };
  }

  // - Link visit telemetry ------------------------------------------------
  // One row per visitor. Counts a new "visit" only if the last one was more
  // than 30 min ago (reloading the page does not inflate the number). Visits by
  // the owner do not count. Visitors without account: HMAC of IP+user-agent with
  // a server secret, the IP is never stored.
  private static readonly VISIT_WINDOW_MS = 30 * 60 * 1000;

  private visitorKey(
    userId: string | null,
    meta: { ip?: string; userAgent?: string } | null,
  ): string | null {
    if (userId) return `u:${userId}`;
    const base = process.env.JWT_SECRET;
    if (!base || !meta?.ip) return null;
    // DERIVED key (fixed label), never the raw JWT_SECRET: the same
    // secret does not serve two purposes (signing sessions and anonymizing visits).
    const secret = createHmac('sha256', base).update('share-visit-v1').digest();
    const hash = createHmac('sha256', secret)
      .update(`${meta.ip}|${meta.userAgent ?? ''}`)
      .digest('hex')
      .slice(0, 32);
    return `a:${hash}`;
  }

  private async recordVisit(
    shareId: string,
    ownerId: string,
    userId: string | null,
    meta: { ip?: string; userAgent?: string } | null,
  ): Promise<void> {
    if (userId === ownerId) return;
    const viewerKey = this.visitorKey(userId, meta);
    if (!viewerKey) return;
    try {
      const now = new Date();
      const existing = await this.prisma.shareVisit.findUnique({
        where: {
          notebookShareId_viewerKey: { notebookShareId: shareId, viewerKey },
        },
      });
      if (!existing) {
        await this.prisma.shareVisit.create({
          data: {
            notebookShareId: shareId,
            viewerKey,
            viewerUserId: userId,
          },
        });
        return;
      }
      const isNewVisit =
        now.getTime() - existing.lastVisitAt.getTime() >
        NotebookService.VISIT_WINDOW_MS;
      await this.prisma.shareVisit.update({
        where: { id: existing.id },
        data: {
          lastVisitAt: now,
          ...(isNewVisit ? { count: { increment: 1 } } : {}),
          // Whoever opened without a session and later logged in gets a name.
          ...(userId && !existing.viewerUserId ? { viewerUserId: userId } : {}),
        },
      });
    } catch (error) {
      // Telemetry can never break opening the lesson.
      this.logger.warn(`recordVisit failed: ${(error as Error).message}`);
    }
  }

  /** Owner side: who opened the link and how many times. */
  async getShareVisits(userId: string, entryId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);
    const share = await this.prisma.notebookShare.findUnique({
      where: { notebookEntryId: entryId },
      select: { id: true },
    });
    if (!share) return { totalVisits: 0, uniqueVisitors: 0, viewers: [] };

    const rows = await this.prisma.shareVisit.findMany({
      where: { notebookShareId: share.id },
      orderBy: { lastVisitAt: 'desc' },
      take: 200,
      select: {
        count: true,
        firstVisitAt: true,
        lastVisitAt: true,
        viewerUser: { select: { name: true, avatarUrl: true } },
      },
    });
    return {
      totalVisits: rows.reduce((sum, r) => sum + r.count, 0),
      uniqueVisitors: rows.length,
      viewers: rows.map((r) => ({
        // null = visitor without account (anonymous).
        name: r.viewerUser?.name ?? null,
        avatarUrl: r.viewerUser?.avatarUrl ?? null,
        isAnonymous: !r.viewerUser,
        count: r.count,
        firstVisitAt: r.firstVisitAt,
        lastVisitAt: r.lastVisitAt,
      })),
    };
  }

  // Public, WITHOUT a class level JwtAuthGuard (see NotebookShareController),
  // but with OptionalJwtAuthGuard on this specific route: `requestingUserId`
  // is filled when the requester already has a session, and is null when they do
  // not. Both cases are valid, the difference is only what this method
  // decides to return. The UUID token remains the only credential that
  // PROVES knowledge of the link; it neither confirms nor denies whether `token`
  // "almost matches" anything (simple findUnique, generic 404).
  async getSharedEntry(
    token: string,
    requestingUserId: string | null,
    visitor: { ip?: string; userAgent?: string } | null = null,
  ): Promise<SharedEntryResult> {
    const share = await this.prisma.notebookShare.findUnique({
      where: { token, notebookEntry: NOT_DELETED },
      include: {
        notebookEntry: {
          include: {
            area: { select: { name: true, colorHex: true } },
            photos: { orderBy: { position: 'asc' } },
            attachments: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    if (!share)
      throw new NotFoundException('This share link is invalid or was removed.');

    void this.recordVisit(
      share.id,
      share.createdByUserId,
      requestingUserId,
      visitor,
    );

    const access = await resolveShareAccess(
      this.prisma,
      share,
      requestingUserId,
    );
    if (access.state !== 'ok') {
      return access.state === 'invited'
        ? { status: 'invited', requestId: access.requestId }
        : { status: access.state };
    }
    const role = access.role;

    const hasPendingProposal =
      role === 'EDITOR' && requestingUserId
        ? (await this.prisma.notebookChangeProposal.count({
            where: {
              notebookEntryId: share.notebookEntryId,
              proposedByUserId: requestingUserId,
              status: 'PENDING',
            },
          })) > 0
        : false;

    return {
      status: 'ok',
      role,
      hasPendingProposal,
      context: await this.sharedEntryContext(
        share.createdByUserId,
        share.notebookEntryId,
        requestingUserId,
      ),
      entry: await this.buildSharedEntryView(share.notebookEntry),
    };
  }

  private async sharedEntryContext(
    ownerId: string,
    entryId: string,
    viewerId: string | null,
  ): Promise<SharedEntryContext> {
    if (viewerId === ownerId) return { ownEntryId: entryId, owner: null };
    if (!viewerId || !(await areFriends(this.prisma, ownerId, viewerId))) {
      return { ownEntryId: null, owner: null };
    }
    const owner = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { id: true, name: true, avatarUrl: true },
    });
    return {
      ownEntryId: null,
      owner: owner
        ? { userId: owner.id, name: owner.name, avatarUrl: owner.avatarUrl }
        : null,
    };
  }

  /**
   * Fields of an entry that whoever reads it through a share can see (never internal
   * ids nor the owner). Used by links and by access between friends.
   */
  async buildSharedEntryView(entry: {
    title: string;
    entryType: string;
    classNumber: number | null;
    textContent: string | null;
    drawingStrokes: unknown;
    tables: unknown;
    canvasShapes: unknown;
    canvasLinks: unknown;
    canvasTexts: unknown;
    canvasHeight: number | null;
    usefulLinks: unknown;
    date: Date;
    // Version read: the co-owner form sends it back on save (409 if it changed).
    updatedAt?: Date;
    area: { name: string; colorHex: string | null };
    photos: { id: string; storagePath: string }[];
    attachments: {
      id: string;
      storagePath: string;
      originalFileName: string;
    }[];
  }): Promise<Record<string, unknown>> {
    const withUrls = await this.attachSignedUrls(entry);
    return {
      title: withUrls.title,
      entryType: withUrls.entryType,
      classNumber: withUrls.classNumber,
      textContent: withUrls.textContent,
      drawingStrokes: withUrls.drawingStrokes,
      tables: withUrls.tables,
      canvasShapes: withUrls.canvasShapes,
      canvasLinks: withUrls.canvasLinks,
      canvasTexts: withUrls.canvasTexts,
      canvasHeight: withUrls.canvasHeight,
      usefulLinks: withUrls.usefulLinks,
      date: withUrls.date,
      updatedAt: withUrls.updatedAt,
      area: entry.area,
      photos: withUrls.photos,
      attachments: withUrls.attachments,
    };
  }

  async addPhoto(userId: string, entryId: string, file: Express.Multer.File) {
    const entry = await this.findOwnedEntryOrThrow(userId, entryId);

    // Never trust the mimetype declared by the client: detects the real
    // type by magic bytes, same pattern as uploadAvatar in
    // auth.service.ts.
    const detected = await fileTypeFromBuffer(file.buffer);
    const ext = detected ? ALLOWED_MIME_TO_EXT[detected.mime] : undefined;
    if (!ext || !detected) {
      throw new BadRequestException(
        'Unsupported image format. Use PNG, JPG or WEBP.',
      );
    }

    const path = `${userId}/${entryId}/${randomUUID()}.${ext}`;
    const { error: uploadError } = await this.storage.storage
      .from(NOTEBOOK_BUCKET)
      .upload(path, file.buffer, { contentType: detected.mime, upsert: false });

    if (uploadError) {
      this.logger.error(
        'Error uploading notebook photo to Supabase',
        uploadError,
      );
      throw new BadRequestException(
        'Could not upload the photo. Please try again.',
      );
    }

    const nextPosition = entry.photos.length;
    const photo = await this.prisma.notebookPhoto.create({
      data: {
        notebookEntryId: entryId,
        storagePath: path,
        position: nextPosition,
      },
    });

    const { data: signedUrlData, error: signError } = await this.storage.storage
      .from(NOTEBOOK_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signError) {
      this.logger.warn(
        `Could not sign URL for new notebook photo: ${signError.message}`,
      );
    }

    return { ...photo, url: signedUrlData?.signedUrl ?? null };
  }

  async removePhoto(userId: string, entryId: string, photoId: string) {
    await this.findOwnedEntryOrThrow(userId, entryId);

    const photo = await this.prisma.notebookPhoto.findFirst({
      where: { id: photoId, notebookEntryId: entryId },
    });
    if (!photo) throw new NotFoundException('Photo not found.');

    const { error } = await this.storage.storage
      .from(NOTEBOOK_BUCKET)
      .remove([photo.storagePath]);
    if (error) {
      this.logger.error('Error deleting notebook photo from Supabase', error);
      throw new BadRequestException(
        'Could not delete the photo. Please try again.',
      );
    }

    await this.prisma.notebookPhoto.delete({
      where: {
        id: photoId,
        notebookEntryId: entryId,
        notebookEntry: { userId },
      },
    });
    return { deleted: true };
  }

  async addAttachment(
    userId: string,
    entryId: string,
    file: Express.Multer.File,
  ) {
    const entry = await this.findOwnedEntryOrThrow(userId, entryId);

    if (entry.attachments.length >= ATTACHMENT_MAX_PER_ENTRY) {
      throw new BadRequestException(
        `Each entry can have at most ${ATTACHMENT_MAX_PER_ENTRY} files attached.`,
      );
    }

    const { originalFileName, ext, content, contentType } =
      await validateAttachmentUpload(file);

    const path = `${userId}/${entryId}/${randomUUID()}.${ext}`;
    const { error: uploadError } = await this.storage.storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, content, {
        contentType,
        upsert: false,
      });

    if (uploadError) {
      this.logger.error(
        'Error uploading notebook attachment to Supabase',
        uploadError,
      );
      throw new BadRequestException(
        'Could not upload the file. Please try again.',
      );
    }

    const attachment = await this.prisma.notebookAttachment.create({
      data: {
        notebookEntryId: entryId,
        storagePath: path,
        originalFileName,
        extension: ext,
        sizeBytes: content.length,
      },
    });

    const { data: signedUrlData, error: signError } = await this.storage.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS, {
        download: originalFileName,
      });
    if (signError) {
      this.logger.warn(
        `Could not sign URL for new notebook attachment: ${signError.message}`,
      );
    }

    return { ...attachment, url: signedUrlData?.signedUrl ?? null };
  }

  async removeAttachment(
    userId: string,
    entryId: string,
    attachmentId: string,
  ) {
    await this.findOwnedEntryOrThrow(userId, entryId);

    const attachment = await this.prisma.notebookAttachment.findFirst({
      where: { id: attachmentId, notebookEntryId: entryId },
    });
    if (!attachment) throw new NotFoundException('Attachment not found.');

    const { error } = await this.storage.storage
      .from(ATTACHMENT_BUCKET)
      .remove([attachment.storagePath]);
    if (error) {
      this.logger.error(
        'Error deleting notebook attachment from Supabase',
        error,
      );
      throw new BadRequestException(
        'Could not delete the file. Please try again.',
      );
    }

    await this.prisma.notebookAttachment.delete({
      where: { id: attachmentId },
    });
    return { deleted: true };
  }

  // --- AreaScheduleLink -----------------------------------------------

  async findScheduleLink(userId: string, areaId: string) {
    const link = await this.prisma.areaScheduleLink.findFirst({
      where: { userId, areaId },
    });
    // NEVER return a bare `null` from here: a controller returning null
    // leaves response serialization dependent on how
    // Nest/Express handles that specific case (this was seen going out without
    // the right Content-Type on some clients). An object, even empty
    // inside, always serializes the same way.
    return { scheduleSubject: link?.scheduleSubject ?? null };
  }

  async upsertScheduleLink(userId: string, dto: UpsertScheduleLinkDto) {
    await this.assertAreaExists(userId, dto.areaId);

    const existingForSubject = await this.prisma.areaScheduleLink.findUnique({
      where: {
        userId_scheduleSubject: {
          userId,
          scheduleSubject: dto.scheduleSubject,
        },
      },
    });
    if (existingForSubject && existingForSubject.areaId !== dto.areaId) {
      throw new ConflictException(
        `"${dto.scheduleSubject}" is already linked to a different area.`,
      );
    }

    const existingForArea = await this.prisma.areaScheduleLink.findFirst({
      where: { userId, areaId: dto.areaId },
    });

    if (existingForArea) {
      return this.prisma.areaScheduleLink.update({
        where: { id: existingForArea.id },
        data: { scheduleSubject: dto.scheduleSubject },
      });
    }

    return this.prisma.areaScheduleLink.create({
      data: {
        userId,
        areaId: dto.areaId,
        scheduleSubject: dto.scheduleSubject,
      },
    });
  }

  async removeScheduleLink(userId: string, areaId: string) {
    const existing = await this.prisma.areaScheduleLink.findFirst({
      where: { userId, areaId },
    });
    if (!existing)
      throw new NotFoundException('No schedule link for this area.');

    await this.prisma.areaScheduleLink.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  // - Class detection ---------------------------------------------------

  /**
   * Returns the ClassOccurrence of today for this Area (via AreaScheduleLink)
   * whose window [startMinutes, endMinutes] covers the current time (with
   * margin). The class number (classNumber) is NOT suggested here: the
   * frontend computes it from the already loaded entries of that Area
   * (largest existing classNumber + 1), because only it knows which ones already
   * exist without another trip to the DB, and because the number must be
   * repeatable on purpose when one physical class served two different
   * courses (see the original user request).
   */
  async detectClassNow(userId: string, areaId: string) {
    const { scheduleSubject } = await this.findScheduleLink(userId, areaId);

    // Lisbon time (the process runs in UTC): classes store the day as
    // UTC midnight of the Lisbon calendar day.
    const { today, nowMinutes } = getLisbonNow();

    const todaysOccurrences = await this.prisma.classOccurrence.findMany({
      where: {
        userId,
        // No link yet: looks at all of the classes today and tries to
        // match by course name (see matchesAreaName).
        ...(scheduleSubject ? { subject: scheduleSubject } : {}),
        date: today,
        // A cancelled class does not suggest a notebook entry.
        cancelled: false,
      },
    });

    const isRunningNow = (occ: { startMinutes: number; endMinutes: number }) =>
      nowMinutes >= occ.startMinutes - CLASS_MATCH_MARGIN_MINUTES &&
      nowMinutes <= occ.endMinutes + CLASS_MATCH_MARGIN_MINUTES;

    if (scheduleSubject) {
      return { occurrence: todaysOccurrences.find(isRunningNow) ?? null };
    }

    const area = await this.prisma.area.findFirst({
      where: { id: areaId, ...accessibleAreaWhere(userId) },
      select: { name: true },
    });
    const match = area
      ? todaysOccurrences.find(
          (occ) => isRunningNow(occ) && matchesAreaName(occ.subject, area.name),
        )
      : undefined;
    if (!match) return { occurrence: null };

    // Class found by name. The link is NOT saved here: this runs in a
    // GET (no CSRF, and the SameSite=Lax cookie follows top level navigations), so
    // a GET never changes state. `matchedByName` tells the frontend to
    // request the link by POST (upsertScheduleLink).
    return { occurrence: match, matchedByName: true };
  }

  // --- Pesquisa -----------------------------------------------------

  /**
   * Free text search by title, content, course name and date
   * (dd/mm/yyyy). Filters in SQL (insensitive contains, at most
   * NOTEBOOK_SEARCH_MAX_RESULTS) and returns only a summary (no drawings,
   * photos or signed URLs): the full entry comes from
   * GET /notebook/entries/:id when it is opened (B-24/S-08).
   *
   * The formatted date cannot be expressed in SQL, so a query with only
   * digits and slashes reads only (id, date) and filters in JS.
   */
  async search(
    userId: string,
    query: string,
  ): Promise<NotebookSearchResultView[]> {
    const q = query.trim();
    if (!q) return [];

    const dateIds = DATE_QUERY_PATTERN.test(q)
      ? (
          await this.prisma.notebookEntry.findMany({
            where: { userId },
            select: { id: true, date: true },
          })
        )
          .filter((entry) => formatEntryDate(entry.date).includes(q))
          .map((entry) => entry.id)
      : [];

    const text = { contains: q, mode: 'insensitive' as const };
    const rows = await this.prisma.notebookEntry.findMany({
      where: {
        userId,
        OR: [
          { title: text },
          { textContent: text },
          { area: { name: text } },
          ...(dateIds.length > 0 ? [{ id: { in: dateIds } }] : []),
        ],
      },
      select: {
        id: true,
        areaId: true,
        title: true,
        entryType: true,
        classNumber: true,
        date: true,
        textContent: true,
        area: { select: { id: true, name: true, colorHex: true } },
        _count: { select: { photos: true, attachments: true } },
      },
      orderBy: [{ date: 'desc' }, { id: 'asc' }],
      take: NOTEBOOK_SEARCH_MAX_RESULTS,
    });

    return rows.map(({ textContent, _count, ...rest }) => ({
      ...rest,
      preview: textContent ? textContent.slice(0, SUMMARY_PREVIEW_CHARS) : null,
      photoCount: _count.photos,
      attachmentCount: _count.attachments,
    }));
  }
}
