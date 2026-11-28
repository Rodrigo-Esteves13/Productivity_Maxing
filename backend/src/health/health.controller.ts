import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  // Route deliberately public (no @UseGuards): the frontend pings without a token
  @Get()
  @ApiOperation({
    summary: 'Checks whether the API and database are operational',
  })
  async check() {
    const result = await this.healthService.check();

    // If the DB is down, returns 503 so the frontend can tell "down" from "ok"
    if (result.status === 'error') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }

  // Liveness: only confirms that the process responds. Deliberately does not touch
  // the DB: a transient DB failure must not make Render restart an instance
  // that is perfectly alive.
  @Get('live')
  @ApiOperation({ summary: 'Liveness probe (process is up, no dependencies)' })
  live() {
    return this.healthService.live();
  }

  // Readiness: the instance should only receive traffic if the DB responds.
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (database reachable)' })
  async ready() {
    const result = await this.healthService.check();

    if (result.status === 'error') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
