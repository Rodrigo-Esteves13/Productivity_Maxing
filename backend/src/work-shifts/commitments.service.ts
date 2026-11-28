import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type CommuteMode, type ContractType } from '@prisma/client';
import { parseDateKey } from '../common/date-key.util';
import { PrismaService } from '../prisma/prisma.service';
import { SHIFT_SELECT, toShiftView } from './work-shifts.service';
import type { WorkShiftView } from './work-shifts.service';
import {
  MAX_BUFFER_MINUTES,
  MAX_COMMITMENTS_PER_USER,
} from './work-shifts.constants';
import {
  CreateCommitmentDto,
  EstimateCommitmentCommuteDto,
  UpdateCommitmentDto,
} from './dto/commitment.dto';
import { DistanceMatrixService } from '../maps/distance-matrix.service';
import { isUniqueViolation } from '../common/prisma-errors';

const COMMITMENT_SELECT = {
  id: true,
  name: true,
  commuteMinutes: true,
  address: true,
  commuteMode: true,
  daysOff: true,
  contractType: true,
  endsOn: true,
  worksOnHolidays: true,
} satisfies Prisma.CommitmentSelect;

export interface CommitmentView {
  id: string;
  name: string;
  commuteMinutes: number;
  address: string | null;
  commuteMode: CommuteMode;
  daysOff: number[];
  contractType: ContractType | null;
  endsOn: Date | null;
  worksOnHolidays: boolean;
}

export interface CommitmentWithShifts extends CommitmentView {
  shifts: WorkShiftView[];
}

export interface CommitmentsOverview {
  commitments: CommitmentWithShifts[];
  // Shifts created before locations existed: they remain visible and
  // editable, and can be moved to a location.
  ungroupedShifts: WorkShiftView[];
}

function sortedDaysOff(daysOff: number[] | null): number[] {
  return [...(daysOff ?? [])].sort((a, b) => a - b);
}

@Injectable()
export class CommitmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly distanceMatrix: DistanceMatrixService,
  ) {}

  async overview(userId: string): Promise<CommitmentsOverview> {
    const [commitments, ungrouped] = await Promise.all([
      this.prisma.commitment.findMany({
        where: { userId },
        select: {
          ...COMMITMENT_SELECT,
          shifts: {
            select: SHIFT_SELECT,
            orderBy: [
              { dayOfWeek: 'asc' },
              { date: 'asc' },
              { startMinutes: 'asc' },
            ],
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.workShift.findMany({
        where: { userId, commitmentId: null },
        select: SHIFT_SELECT,
        orderBy: [
          { dayOfWeek: 'asc' },
          { date: 'asc' },
          { startMinutes: 'asc' },
        ],
      }),
    ]);

    return {
      commitments: commitments.map((c) => ({
        id: c.id,
        name: c.name,
        commuteMinutes: c.commuteMinutes,
        address: c.address,
        commuteMode: c.commuteMode,
        daysOff: sortedDaysOff(c.daysOff),
        contractType: c.contractType,
        endsOn: c.endsOn,
        worksOnHolidays: c.worksOnHolidays,
        shifts: c.shifts.map(toShiftView),
      })),
      ungroupedShifts: ungrouped.map(toShiftView),
    };
  }

  async create(
    userId: string,
    dto: CreateCommitmentDto,
  ): Promise<CommitmentView> {
    const count = await this.prisma.commitment.count({ where: { userId } });
    if (count >= MAX_COMMITMENTS_PER_USER) {
      throw new BadRequestException(
        `You can have at most ${MAX_COMMITMENTS_PER_USER} commitments.`,
      );
    }

    try {
      return await this.prisma.commitment.create({
        data: {
          userId,
          name: dto.name,
          commuteMinutes: dto.commuteMinutes,
          address: dto.address || null,
          ...(dto.commuteMode !== undefined && {
            commuteMode: dto.commuteMode,
          }),
          daysOff: dto.daysOff ?? [],
          contractType: dto.contractType ?? null,
          endsOn: dto.endsOn ? parseDateKey(dto.endsOn) : null,
          ...(dto.worksOnHolidays !== undefined && {
            worksOnHolidays: dto.worksOnHolidays,
          }),
        },
        select: COMMITMENT_SELECT,
      });
    } catch (error) {
      throw this.mapWriteError(error);
    }
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateCommitmentDto,
  ): Promise<CommitmentView> {
    try {
      const { count } = await this.prisma.commitment.updateMany({
        where: { id, userId },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.commuteMinutes !== undefined && {
            commuteMinutes: dto.commuteMinutes,
          }),
          ...(dto.address !== undefined && { address: dto.address || null }),
          ...(dto.commuteMode !== undefined && {
            commuteMode: dto.commuteMode,
          }),
          ...(dto.daysOff !== undefined && { daysOff: dto.daysOff }),
          ...(dto.contractType !== undefined && {
            contractType: dto.contractType,
          }),
          ...(dto.endsOn !== undefined && {
            endsOn: dto.endsOn === null ? null : parseDateKey(dto.endsOn),
          }),
          ...(dto.worksOnHolidays !== undefined && {
            worksOnHolidays: dto.worksOnHolidays,
          }),
        },
      });
      if (count === 0) throw this.notFound();
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapWriteError(error);
    }

    const updated = await this.prisma.commitment.findFirst({
      where: { id, userId },
      select: COMMITMENT_SELECT,
    });
    if (!updated) throw this.notFound();
    return updated;
  }

  /**
   * Preview of the home -> address commute (Google Distance Matrix).
   * Saves NOTHING: the form fills the minutes field and the address/mode
   * are only stored when the user saves the location. The origin is always the
   * profile homeAddress (never from the client), so the endpoint cannot be used
   * to query arbitrary routes between two addresses.
   */
  async estimateCommute(
    userId: string,
    dto: EstimateCommitmentCommuteDto,
  ): Promise<{ commuteMinutes: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { homeAddress: true },
    });
    if (!user?.homeAddress) {
      throw new BadRequestException(
        'Set your home address first (Schedule > Commute settings).',
      );
    }
    const minutes = await this.distanceMatrix.getTravelMinutes(
      user.homeAddress,
      dto.address,
      dto.mode,
    );
    return { commuteMinutes: Math.min(minutes, MAX_BUFFER_MINUTES) };
  }

  // Deleting a location also deletes its shifts (DB cascade): that is the
  // requested behaviour ("I stopped working here").
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.commitment.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw this.notFound();
  }

  private notFound(): NotFoundException {
    return new NotFoundException(
      `Commitment not found or you don't have access.`,
    );
  }

  private mapWriteError(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictException(
        'You already have a commitment with that name.',
      );
    }
    return error;
  }
}
