import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Put,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { Role, ApiKeyScope } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { AreasService } from './areas.service';
import { CreateAreaDto } from './dto/create-area.dto';
import { UpdateAreaDto } from './dto/update-area.dto';
import { RejectAreaProposalDto } from './dto/reject-area-proposal.dto';
import { FindAreasQueryDto } from './dto/find-areas-query.dto';
import { SetAreaHiddenDto } from './dto/set-area-hidden.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireApiKeyScope } from '../auth/decorators/require-api-key-scope.decorator';
import { JwtOrApiKeyAuthGuard } from '../auth/guards/jwt-or-api-key-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { ApiKeyScopeGuard } from '../auth/guards/api-key-scope.guard';
import { perMinute } from '../common/throttle.util';
import {
  AREA_CREATE_PER_MINUTE,
  AREA_EDIT_PER_MINUTE,
  AREA_PROPOSAL_PER_MINUTE,
  AREA_VISIBILITY_ALL_PER_MINUTE,
  AREA_VISIBILITY_ONE_PER_MINUTE,
} from './areas.constants';

// Areas model:
// - OFFICIAL (ownerId = null): global catalogue, managed only by ADMIN.
// - PRIVATE (ownerId = user): each user creates and manages their own; nobody
//   else sees them. A private one can be PROPOSED and an admin approves (it
//   becomes official) or rejects (stays private, with the reason).
//
// Security:
// - Reading: the service ALWAYS filters by "official OR mine".
// - Writes by users (create/edit/delete/propose): JwtAuthGuard (real session
//   + CSRF), never API key - a script key must not touch the personal
//   catalogue by accident.
// - Admin routes: Roles(ADMIN) + ApiKeyScope(ADMIN), as before.
// - WATCH the order: static routes (official, proposals) BEFORE ':id',
//   otherwise the ParseUUIDPipe of ':id' would catch them and return 400.

@ApiTags('Area')
@Controller('areas')
export class AreasController {
  constructor(private readonly areasService: AreasService) {}

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_CREATE_PER_MINUTE))
  @Post()
  @ApiOperation({ summary: 'Creates a PERSONAL (private) area for the caller' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() createAreaDto: CreateAreaDto,
  ) {
    return this.areasService.create(user.id, createAreaDto);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @ApiBearerAuth()
  @Post('official')
  @ApiOperation({ summary: 'Creates an OFFICIAL area (Admin only)' })
  createOfficial(
    @CurrentUser() user: AuthenticatedUser,
    @Body() createAreaDto: CreateAreaDto,
  ) {
    return this.areasService.createOfficial(user.id, createAreaDto);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @ApiBearerAuth()
  @Get('proposals')
  @ApiOperation({ summary: 'Lists areas waiting to become official (Admin)' })
  listProposals() {
    return this.areasService.listProposals();
  }

  // Static: must come before ':id/...'.
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_VISIBILITY_ALL_PER_MINUTE))
  @Put('visibility')
  @ApiOperation({ summary: 'Turns ALL official areas on/off for the caller' })
  setAllHidden(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SetAreaHiddenDto,
  ) {
    return this.areasService.setAllOfficialHidden(user.id, dto.hidden);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_VISIBILITY_ONE_PER_MINUTE))
  @Put(':id/visibility')
  @ApiOperation({ summary: 'Turns one official area on/off for the caller' })
  setHidden(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetAreaHiddenDto,
  ) {
    return this.areasService.setHidden(user.id, id, dto.hidden);
  }

  @UseGuards(JwtOrApiKeyAuthGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary:
      "Lists the official areas plus the caller's own personal areas. Optional periodId annotates each area with usedInPeriod (has a task of the caller in that period) - used by the Notebook to group 'this period' first without ever hiding a subject.",
  })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: FindAreasQueryDto,
  ) {
    return this.areasService.findAll(
      user.id,
      query.periodId,
      query.includeHidden === true,
    );
  }

  @UseGuards(JwtOrApiKeyAuthGuard)
  @ApiBearerAuth()
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.areasService.findOne(user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_EDIT_PER_MINUTE))
  @Patch(':id')
  @ApiOperation({
    summary: 'Edits a personal area (owner) or an official one (Admin)',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateAreaDto: UpdateAreaDto,
  ) {
    return this.areasService.update(user, id, updateAreaDto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_EDIT_PER_MINUTE))
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Deletes a personal area (owner) or an official one (Admin)',
    description:
      '409 with code AREA_IN_USE and counts { tasks, notebookEntries, gradeComponents } while the area still has any of them (notes and grade components would be deleted in cascade).',
  })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.areasService.remove(user, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_PROPOSAL_PER_MINUTE))
  @Post(':id/propose')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Proposes your personal area to become official' })
  propose(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.areasService.propose(user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle(perMinute(AREA_PROPOSAL_PER_MINUTE))
  @Post(':id/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraws a pending proposal' })
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.areasService.withdraw(user.id, id);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @ApiBearerAuth()
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approves a proposal: the area becomes official' })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.areasService.approve(user.id, id);
  }

  @UseGuards(JwtOrApiKeyAuthGuard, RolesGuard, ApiKeyScopeGuard)
  @Roles(Role.ADMIN)
  @RequireApiKeyScope(ApiKeyScope.ADMIN)
  @ApiBearerAuth()
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rejects a proposal (stays private to its owner)' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectAreaProposalDto,
  ) {
    return this.areasService.reject(id, dto.note);
  }
}
