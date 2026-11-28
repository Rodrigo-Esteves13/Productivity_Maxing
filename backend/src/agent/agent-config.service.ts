import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudySessionsService } from '../study-sessions/study-sessions.service';
import { UpsertAgentConfigDto } from './dto/upsert-agent-config.dto';
import { AgentFailMode, AgentTriggerMode } from '@prisma/client';

// Default values returned by GET /agent/config when the user has not
// saved any configuration yet. Lets the Agent page show the
// form already filled with something sensible instead of empty fields, without
// polluting the DB with a record just because you opened the page.
const DEFAULTS = {
  triggerMode: AgentTriggerMode.ANY,
  hasOverdueTasks: true,
  hasOverdueCheckins: false,
  minDifficultyToday: null,
  anyTaskToday: false,
  blockDuringFocus: false,
  minProgressStatus: null,
  blockedProcesses: [] as string[],
  blockedDomains: [] as string[],
  failMode: AgentFailMode.CLOSED,
  pollIntervalSeconds: 60,
};

@Injectable()
export class AgentConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studySessions: StudySessionsService,
  ) {}

  /**
   * Is a Focus session running? Only the boolean: the agent does not need
   * to know which task/course you are on. getActive first closes forgotten
   * sessions (no heartbeat), so a closed tab does not leave the
   * block on forever.
   */
  async focusState(userId: string): Promise<{ active: boolean }> {
    return { active: (await this.studySessions.getActive(userId)) !== null };
  }

  async find(userId: string) {
    const config = await this.prisma.agentConfig.findUnique({
      where: { userId },
    });
    if (!config) {
      // Copies of the arrays: DEFAULTS is shared between requests, and anyone
      // mutating the response would contaminate the defaults of all users.
      return {
        ...DEFAULTS,
        blockedProcesses: [...DEFAULTS.blockedProcesses],
        blockedDomains: [...DEFAULTS.blockedDomains],
        isConfigured: false,
      };
    }
    return { ...this.toResponse(config), isConfigured: true };
  }

  async upsert(userId: string, dto: UpsertAgentConfigDto) {
    const config = await this.prisma.agentConfig.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: { ...dto },
    });
    return { ...this.toResponse(config), isConfigured: true };
  }

  // Strips the internal fields (id, userId, timestamps) from the response: the
  // agent and the frontend only need the rules themselves.
  private toResponse(config: {
    id: string;
    userId: string;
    createdAt: Date;
    updatedAt: Date;
    [key: string]: unknown;
  }) {
    const { id, userId, createdAt, updatedAt, ...rest } = config;
    void id;
    void userId;
    void createdAt;
    void updatedAt;
    return rest;
  }
}
