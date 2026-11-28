import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { fileTypeFromBuffer } from 'file-type';
import type { User } from '@prisma/client';
import 'multer';
import { PrismaService } from '../../prisma/prisma.service';
import { getAvatarBucket } from '../../config/app.config';
import { SupabaseClientsService } from './supabase-clients.service';

// Supabase Storage bucket where profile photos are kept. It must exist in the
// Supabase project and be marked as public (Storage -> Buckets -> "avatars" ->
// Public bucket = ON), so that the generated avatarUrl is directly accessible by
// <img src>.
const AVATAR_BUCKET = getAvatarBucket();

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

// Profile photos in Supabase Storage.
@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(
    private prisma: PrismaService,
    private clients: SupabaseClientsService,
  ) {}

  /**
   * Uploads the image to the Supabase Storage bucket and returns the User with
   * the new avatarUrl already saved. If the user already had an old avatar
   * (managed by us, i.e. inside our bucket), tries to delete it afterwards so as
   * not to accumulate junk in the bucket.
   */
  async uploadAvatar(userId: string, file: Express.Multer.File): Promise<User> {
    // Never trust `file.mimetype`, it is the Content-Type the multipart request itself
    // declares, fully controlled by whoever sends the request. We detect the real type
    // from the first bytes of the file (magic bytes), so as not to store/serve as
    // "image" a file that is actually something else.
    const detected = await fileTypeFromBuffer(file.buffer);
    const detectedMime = detected?.mime;
    const ext = detectedMime ? ALLOWED_MIME_TO_EXT[detectedMime] : undefined;

    if (!ext || !detectedMime) {
      throw new BadRequestException(
        'Unsupported image format. Use PNG, JPG, WEBP or GIF.',
      );
    }

    const previousUser = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });

    const path = `${userId}/${randomUUID()}.${ext}`;

    const { error: uploadError } = await this.clients.admin.storage
      .from(AVATAR_BUCKET)
      .upload(path, file.buffer, {
        contentType: detectedMime,
        upsert: false,
      });

    if (uploadError) {
      this.logger.error('Error uploading the avatar to Supabase', uploadError);
      throw new BadRequestException(
        'Could not upload the image. Please try again.',
      );
    }

    const {
      data: { publicUrl },
    } = this.clients.admin.storage.from(AVATAR_BUCKET).getPublicUrl(path);

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: publicUrl },
    });

    // Best-effort: clean up the previous avatar stored in our bucket.
    // Does not block the response or fail the request if it errors.
    this.deleteAvatarFileIfOwned(previousUser.avatarUrl).catch((err: unknown) =>
      this.logger.warn(
        `Could not delete the old avatar: ${err instanceof Error ? err.message : String(err)}`,
      ),
    );

    return updatedUser;
  }

  /** Removes the current profile photo (back to initials in the frontend). */
  async removeAvatar(userId: string): Promise<User> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });

    await this.deleteAvatarFileIfOwned(user.avatarUrl);

    return this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: null },
    });
  }

  async deleteAvatarFileIfOwned(avatarUrl: string | null) {
    if (!avatarUrl) return;

    // We only delete files that live in OUR bucket (avoids trying to delete avatars
    // coming from Google/Discord/GitHub, which are external URLs).
    const marker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
    const markerIndex = avatarUrl.indexOf(marker);
    if (markerIndex === -1) return;

    const path = avatarUrl.slice(markerIndex + marker.length);
    if (!path) return;

    const { error } = await this.clients.admin.storage
      .from(AVATAR_BUCKET)
      .remove([path]);
    if (error) throw error;
  }
}
