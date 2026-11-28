import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  AgentFailMode,
  AgentTriggerMode,
  Difficulty,
  ProgressStatus,
} from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

// Minimum progress accepted in minProgressStatus. COMPLETED makes no sense
// as a "lateness threshold" (it is the opposite), so it is left out of the
// accepted list even though it is a valid value of the ProgressStatus enum in the schema.
const ALLOWED_MIN_PROGRESS_STATUS = [
  ProgressStatus.AHEAD,
  ProgressStatus.ON_TRACK,
  ProgressStatus.BEHIND,
  ProgressStatus.VERY_BEHIND,
];

export class UpsertAgentConfigDto {
  @ApiPropertyOptional({
    enum: AgentTriggerMode,
    example: AgentTriggerMode.ANY,
  })
  @IsOptional()
  @IsEnum(AgentTriggerMode)
  triggerMode?: AgentTriggerMode;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasOverdueTasks?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  hasOverdueCheckins?: boolean;

  @ApiPropertyOptional({
    enum: Difficulty,
    nullable: true,
    example: Difficulty.HARD,
    description: 'null disables this rule',
  })
  @IsOptional()
  @ValidateIf((o: UpsertAgentConfigDto) => o.minDifficultyToday !== null)
  @IsEnum(Difficulty)
  minDifficultyToday?: Difficulty | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  anyTaskToday?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Block while a Focus (study) session is running.',
  })
  @IsOptional()
  @IsBoolean()
  blockDuringFocus?: boolean;

  @ApiPropertyOptional({
    enum: ALLOWED_MIN_PROGRESS_STATUS,
    nullable: true,
    example: ProgressStatus.BEHIND,
    description:
      'null disables this rule. COMPLETED is not an accepted value here.',
  })
  @IsOptional()
  @ValidateIf((o: UpsertAgentConfigDto) => o.minProgressStatus !== null)
  @IsEnum(ALLOWED_MIN_PROGRESS_STATUS)
  minProgressStatus?: ProgressStatus | null;

  @ApiPropertyOptional({ example: ['steam.exe', 'Discord.exe'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  blockedProcesses?: string[];

  @ApiPropertyOptional({ example: ['youtube.com', 'instagram.com'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  blockedDomains?: string[];

  @ApiPropertyOptional({ enum: AgentFailMode, example: AgentFailMode.CLOSED })
  @IsOptional()
  @IsEnum(AgentFailMode)
  failMode?: AgentFailMode;

  @ApiPropertyOptional({
    example: 60,
    description: 'Cada quantos segundos o agente volta a consultar a API',
  })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(3600)
  pollIntervalSeconds?: number;
}
