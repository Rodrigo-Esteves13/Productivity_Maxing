import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MEDICATION_DISCLAIMER_VERSION } from './wellbeing.constants';

export interface MedicationDisclaimerStatus {
  version: number;
  acceptedVersion: number | null;
  acceptedAt: Date | null;
  acceptedLocale: string | null;
  accepted: boolean;
}

// Medication legal disclaimer: the user must accept the current version
// before adding medications or logging intakes. Stores when
// and which version was accepted.
@Injectable()
export class MedicationDisclaimerService {
  constructor(private readonly prisma: PrismaService) {}

  async status(userId: string): Promise<MedicationDisclaimerStatus> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        medicationDisclaimerVersion: true,
        medicationDisclaimerAcceptedAt: true,
        medicationDisclaimerLocale: true,
      },
    });
    const acceptedVersion = user?.medicationDisclaimerVersion ?? null;
    return {
      version: MEDICATION_DISCLAIMER_VERSION,
      acceptedVersion,
      acceptedAt: user?.medicationDisclaimerAcceptedAt ?? null,
      acceptedLocale: user?.medicationDisclaimerLocale ?? null,
      accepted: acceptedVersion === MEDICATION_DISCLAIMER_VERSION,
    };
  }

  // Only accepts the current version: an old client with other text must
  // reload and read the new disclaimer.
  async accept(
    userId: string,
    version: number,
    locale: string,
  ): Promise<MedicationDisclaimerStatus> {
    if (version !== MEDICATION_DISCLAIMER_VERSION) {
      throw new BadRequestException(
        'The notice has changed. Reload the page and read it again.',
      );
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        medicationDisclaimerVersion: version,
        medicationDisclaimerAcceptedAt: new Date(),
        medicationDisclaimerLocale: locale,
      },
    });
    return this.status(userId);
  }

  async assertAccepted(userId: string): Promise<void> {
    const { accepted } = await this.status(userId);
    if (!accepted) {
      throw new ForbiddenException(
        'Read and accept the medication notice first.',
      );
    }
  }
}
