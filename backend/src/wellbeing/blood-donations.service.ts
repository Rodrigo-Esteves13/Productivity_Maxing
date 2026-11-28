import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getLisbonNow, parseDateKey, toDateKey } from '../common/date-key.util';
import {
  CreateBloodDonationDto,
  UpdateBloodDonationDto,
} from './dto/blood-donation.dto';
import { MAX_BLOOD_DONATIONS_PER_USER } from './wellbeing.constants';

const DONATION_SELECT = {
  id: true,
  date: true,
  type: true,
  location: true,
  note: true,
} satisfies Prisma.BloodDonationSelect;

type DonationRow = Prisma.BloodDonationGetPayload<{
  select: typeof DONATION_SELECT;
}>;

const toView = (row: DonationRow) => ({ ...row, date: toDateKey(row.date) });

// Record of one's own blood donations. The app does not say whether the person can
// donate (that is up to the blood service); it only keeps the history.
@Injectable()
export class BloodDonationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.bloodDonation.findMany({
      where: { userId },
      orderBy: { date: 'desc' },
      take: MAX_BLOOD_DONATIONS_PER_USER,
      select: DONATION_SELECT,
    });
    return rows.map(toView);
  }

  async create(userId: string, dto: CreateBloodDonationDto) {
    const date = parseDateKey(dto.date);
    if (date > getLisbonNow().today) {
      throw new BadRequestException(
        'The donation date cannot be in the future.',
      );
    }
    const count = await this.prisma.bloodDonation.count({ where: { userId } });
    if (count >= MAX_BLOOD_DONATIONS_PER_USER) {
      throw new BadRequestException('Too many donations recorded.');
    }
    const row = await this.prisma.bloodDonation.create({
      data: {
        userId,
        date,
        type: dto.type,
        location: dto.location ?? null,
        note: dto.note ?? null,
      },
      select: DONATION_SELECT,
    });
    return toView(row);
  }

  async update(userId: string, id: string, dto: UpdateBloodDonationDto) {
    let date: Date | undefined;
    if (dto.date !== undefined) {
      date = parseDateKey(dto.date);
      if (date > getLisbonNow().today) {
        throw new BadRequestException(
          'The donation date cannot be in the future.',
        );
      }
    }
    // updateMany with userId: never touches another user's donation.
    const { count } = await this.prisma.bloodDonation.updateMany({
      where: { id, userId },
      data: {
        ...(date ? { date } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.location !== undefined
          ? { location: dto.location.trim() || null }
          : {}),
        ...(dto.note !== undefined ? { note: dto.note.trim() || null } : {}),
      },
    });
    if (count === 0) throw new NotFoundException('Donation not found.');
    const row = await this.prisma.bloodDonation.findFirstOrThrow({
      where: { id, userId },
      select: DONATION_SELECT,
    });
    return toView(row);
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.bloodDonation.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException('Donation not found.');
  }
}
