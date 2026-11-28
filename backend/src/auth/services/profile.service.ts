import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { isTwoFactorEnabled } from '../../config/app.config';

// SINGLE shape of the profile returned to the frontend (GET /auth/me,
// PATCH /auth/me, avatar upload/removal). Explicit list of fields: returning the
// whole User row exposed supabaseAuthId, tokenVersion, the encrypted TOTP secret,
// the recovery code hashes and the .ics feed token. It has to be the same on every
// route because the frontend replaces the in-memory user with the response (derived
// fields such as hasPassword/emailVerified included).
const PROFILE_SELECT = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  role: true,
  createdAt: true,
  // Active dashboard (Program + Period) - the frontend uses this to know right at
  // startup which selector to show preselected, without needing an extra request.
  activeProgramId: true,
  activePeriodId: true,
  // Schedule/study plan (Phase 6) - see User.commuteMinutes in schema.prisma. The
  // frontend needs this right at startup to prefill CommuteSettingsCard without an
  // extra request.
  commuteMinutes: true,
  commuteMode: true,
  homeAddress: true,
  campusAddress: true,
  quietHoursStart: true,
  quietHoursEnd: true,
  // Only used to derive emailVerified below.
  emailVerifiedAt: true,
  deadlineEmailReminders: true,
  deadlinePushReminders: true,
  mutedPushKinds: true,
  spacedReviewsEnabled: true,
  notesPrivateByDefault: true,
  // Only for twoFactorEnabled (the secret never leaves the backend).
  twoFactorEnabledAt: true,
  // Only used to derive hasPassword below - never leaves the backend.
  supabaseAuthId: true,
} as const;

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async build(userId: string) {
    const profile = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });

    if (!profile) {
      throw new UnauthorizedException('User not found');
    }

    const { supabaseAuthId, emailVerifiedAt, twoFactorEnabledAt, ...rest } =
      profile;
    // hasPassword tells the frontend whether to show "Change password" or
    // "Add password" in EditProfileModal - true only when a real credential in
    // Supabase Auth is already associated with this User.
    return {
      ...rest,
      hasPassword: !!supabaseAuthId,
      emailVerified: emailVerifiedAt !== null,
      twoFactorAvailable: isTwoFactorEnabled(),
      twoFactorEnabled: twoFactorEnabledAt !== null,
    };
  }
}
