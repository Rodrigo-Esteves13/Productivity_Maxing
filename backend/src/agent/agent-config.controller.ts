import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AgentConfigService } from './agent-config.service';
import { UpsertAgentConfigDto } from './dto/upsert-agent-config.dto';
import { JwtOrApiKeyAuthGuard } from '../auth/guards/jwt-or-api-key-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  AGENT_CONFIG_READS_PER_MINUTE,
  AGENT_CONFIG_WRITES_PER_MINUTE,
} from './agent-config.constants';

// Same guard as TasksController: this route is called both by the Agent
// page in the app (normal JWT session) and by the local pmaxing-agent running
// on your machine (x-api-key header), see JwtOrApiKeyAuthGuard.
@ApiTags('Agent')
@ApiBearerAuth()
@UseGuards(JwtOrApiKeyAuthGuard)
@Controller('agent/config')
export class AgentConfigController {
  constructor(private readonly agentConfigService: AgentConfigService) {}

  // The Go agent polls this endpoint periodically (minimum 60s, see
  // BootstrapPollIntervalSeconds in config.go). An explicit limit tighter
  // than the global default (100/min, see ThrottlerModule in
  // app.module.ts) documents that contract and prevents a compromised key
  // from polling aggressively without being slowed down.
  @Get()
  @Throttle(perMinute(AGENT_CONFIG_READS_PER_MINUTE))
  find(@CurrentUser() user: AuthenticatedUser) {
    return this.agentConfigService.find(user.id);
  }

  // Literal before any route with a parameter. Same limit as the config
  // GET: the agent polls both in the same cycle.
  @Get('focus')
  @Throttle(perMinute(AGENT_CONFIG_READS_PER_MINUTE))
  focus(@CurrentUser() user: AuthenticatedUser) {
    return this.agentConfigService.focusState(user.id);
  }

  @Put()
  @Throttle(perMinute(AGENT_CONFIG_WRITES_PER_MINUTE))
  upsert(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertAgentConfigDto,
  ) {
    return this.agentConfigService.upsert(user.id, dto);
  }
}
