import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  FinanceAccountType,
  FinanceEntryKind,
  FinanceFrequency,
  FinanceGoalKind,
  FinanceInterestKind,
  FinancePayDayRule,
} from '@prisma/client';
import {
  ANALYTICS_GRANULARITIES,
  FINANCE_ACCOUNT_NAME_MAX_LENGTH,
  FINANCE_CATEGORIES,
  FINANCE_CURRENCIES,
  FINANCE_DEBTOR_NAME_MAX_LENGTH,
  FINANCE_GOAL_NAME_MAX_LENGTH,
  FINANCE_HOLDING_NAME_MAX_LENGTH,
  FINANCE_NOTE_MAX_LENGTH,
  INTEREST_RATE_DECIMALS,
  MAX_AMOUNT_CENTS,
  MAX_FINANCE_BULK_ENTRIES,
  MAX_FINANCE_IMPORT_ROWS,
  MAX_FINANCE_RELINK_IDS,
  MAX_RESTORE_PAYMENT_LINKS,
  MAX_INTEREST_RATE_PCT,
  MAX_LATE_RISK_PCT,
  MAX_PAID_IN_ARREARS_MONTHS,
  MAX_PAY_DAY,
  MAX_SKIP_OCCURRENCES,
  MIN_PAY_DAY,
  QUANTITY_PATTERN,
  FINANCE_MONTH_PATTERN,
  QUOTE_SYMBOL_MAX_LENGTH,
  QUOTE_SYMBOL_PATTERN,
  type AnalyticsGranularity,
} from '../finance.constants';
import { DATE_KEY_PATTERN } from '../../common/date-key.util';
import { IsRealDateKey } from '../../common/validators/is-real-date-key.decorator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const upperTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const DATE_MESSAGE = (field: string) =>
  `${field} must be formatted YYYY-MM-DD.`;

// POST idempotency (also accepted in the Idempotency-Key header). The same
// repeated uuid returns the already created row. Only on creates: Updates omit it.
class ClientRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;
}
const CLIENT_REQUEST_FIELD = ['clientRequestId'] as const;

export class UpdateFinanceSettingsDto {
  @ApiPropertyOptional({ enum: FINANCE_CURRENCIES })
  @IsOptional()
  @IsIn(FINANCE_CURRENCIES)
  currency?: string;

  // Legacy (before accounts): can be negative (overdraft). Prefer
  // FinanceAccount; see finance.contract.ts.
  @ApiPropertyOptional({ example: 125000, deprecated: true })
  @IsOptional()
  @IsInt()
  @Min(-MAX_AMOUNT_CENTS)
  @Max(MAX_AMOUNT_CENTS)
  balanceCents?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_CENTS)
  monthlyBudgetCents?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_CENTS)
  leisureBudgetCents?: number | null;
}

export class CreateFinanceEntryDto extends ClientRequestDto {
  @ApiProperty({ enum: FinanceEntryKind })
  @IsEnum(FinanceEntryKind)
  kind: FinanceEntryKind;

  @ApiProperty({ example: 4250 })
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  amountCents: number;

  @ApiProperty({ enum: FINANCE_CATEGORIES })
  @IsIn(FINANCE_CATEGORIES)
  category: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(FINANCE_NOTE_MAX_LENGTH)
  note?: string;

  @ApiProperty({ example: '2026-10-28' })
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: 'date must be formatted YYYY-MM-DD.' })
  date: string;

  // Legacy: true = MONTHLY on the day of `date`. `frequency` wins if both are sent.
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsBoolean()
  recurring?: boolean;

  // null/absent = happens once.
  @ApiPropertyOptional({ enum: FinanceFrequency, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsEnum(FinanceFrequency)
  frequency?: FinanceFrequency | null;

  // Only with frequency MONTHLY. null = same day as `date`.
  @ApiPropertyOptional({ enum: FinancePayDayRule, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsEnum(FinancePayDayRule)
  payDayRule?: FinancePayDayRule | null;

  // Only with payDayRule FIXED_DAY. Clipped to the end of short months.
  @ApiPropertyOptional({
    minimum: MIN_PAY_DAY,
    maximum: MAX_PAY_DAY,
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(MIN_PAY_DAY)
  @Max(MAX_PAY_DAY)
  payDay?: number | null;

  // Last day (inclusive) with occurrences. Cancelling a subscription = setting an end.
  @ApiPropertyOptional({ example: '2027-06-30', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: DATE_MESSAGE('endDate') })
  endDate?: string | null;

  // Label only: does not touch the account balance.
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  accountId?: string | null;

  // Only with repetition: the first N occurrences do not count (e.g. this
  // month's salary was already received). `date` is still the anchor.
  @ApiPropertyOptional({ minimum: 0, maximum: MAX_SKIP_OCCURRENCES })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_SKIP_OCCURRENCES)
  skipFirstOccurrences?: number;

  // MONTHLY only: month M pays in month M+N.
  @ApiPropertyOptional({ minimum: 0, maximum: MAX_PAID_IN_ARREARS_MONTHS })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PAID_IN_ARREARS_MONTHS)
  paidInArrearsMonths?: number;

  // Only INCOME with repetition: withheld on the first occurrence, returned at
  // endDate. null = no withholding.
  @ApiPropertyOptional({ example: 40000, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  withheldCents?: number | null;

  // "Money owed to me": one-off INCOME only. Does not count until receivedAt.
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isOwed?: boolean;

  @ApiPropertyOptional({ example: 'Joao', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(FINANCE_DEBTOR_NAME_MAX_LENGTH)
  debtorName?: string | null;

  // Due date. Required when there is interest.
  @ApiPropertyOptional({ example: '2027-01-31', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: DATE_MESSAGE('expectedDate') })
  expectedDate?: string | null;

  // The person's estimate of NOT being paid on time (0-100).
  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_LATE_RISK_PCT,
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_LATE_RISK_PCT)
  latePaymentRiskPct?: number | null;

  // Annual rate in %, up to 3 decimals.
  @ApiPropertyOptional({ example: 4.5, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber({ maxDecimalPlaces: INTEREST_RATE_DECIMALS })
  @Min(0)
  @Max(MAX_INTEREST_RATE_PCT)
  interestRatePct?: number | null;

  @ApiPropertyOptional({ enum: FinanceInterestKind, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsEnum(FinanceInterestKind)
  interestKind?: FinanceInterestKind | null;

  // Mark as received: becomes a normal entry on that day.
  @ApiPropertyOptional({ example: '2026-11-20', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: DATE_MESSAGE('receivedAt') })
  receivedAt?: string | null;
}

export class BulkDeleteFinanceEntriesDto {
  @ApiProperty({ type: [String], maxItems: MAX_FINANCE_BULK_ENTRIES })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FINANCE_BULK_ENTRIES)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids: string[];
}

// A deleted transaction, as bulk-delete returns it. clientRequestId is the
// old id (repeating Undo does not duplicate). The payment ids only relink
// the person's own payments that were left unlinked.
export class RestoreFinanceEntryDto extends CreateFinanceEntryDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_RESTORE_PAYMENT_LINKS,
    description: 'Owed payments that pointed to this debt.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_RESTORE_PAYMENT_LINKS)
  @IsUUID(undefined, { each: true })
  debtPaymentIds?: string[];

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  incomePaymentId?: string | null;
}

export class RestoreFinanceEntriesDto {
  @ApiProperty({
    type: [RestoreFinanceEntryDto],
    maxItems: MAX_FINANCE_BULK_ENTRIES,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FINANCE_BULK_ENTRIES)
  @ValidateNested({ each: true })
  @Type(() => RestoreFinanceEntryDto)
  entries: RestoreFinanceEntryDto[];
}

export class CreateOwedPaymentDto {
  @ApiProperty({ example: 5000 })
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  amountCents: number;

  @ApiProperty({ example: '2026-03-14' })
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: DATE_MESSAGE('paidAt') })
  paidAt: string;
}

export class UpdateFinanceEntryDto extends PartialType(
  OmitType(CreateFinanceEntryDto, CLIENT_REQUEST_FIELD),
) {}

// A row of the export CSV. Without debt fields or salary rules:
// goes in as a simple entry (with optional repetition). The account comes by
// name and only links to the person's own account.
export class ImportFinanceEntryRowDto {
  @ApiProperty({ enum: FinanceEntryKind })
  @IsEnum(FinanceEntryKind)
  kind: FinanceEntryKind;

  @ApiProperty({ example: 4250 })
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  amountCents: number;

  @ApiProperty({ enum: FINANCE_CATEGORIES })
  @IsIn(FINANCE_CATEGORIES)
  category: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(FINANCE_NOTE_MAX_LENGTH)
  note?: string;

  @ApiProperty({ example: '2026-10-28' })
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, { message: DATE_MESSAGE('date') })
  date: string;

  @ApiPropertyOptional({ enum: FinanceFrequency, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsEnum(FinanceFrequency)
  frequency?: FinanceFrequency | null;

  @ApiPropertyOptional({ example: 'Revolut', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(FINANCE_ACCOUNT_NAME_MAX_LENGTH)
  accountName?: string | null;
}

export class ImportFinanceEntriesDto extends ClientRequestDto {
  @ApiProperty({
    type: [ImportFinanceEntryRowDto],
    maxItems: MAX_FINANCE_IMPORT_ROWS,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FINANCE_IMPORT_ROWS)
  @ValidateNested({ each: true })
  @Type(() => ImportFinanceEntryRowDto)
  rows: ImportFinanceEntryRowDto[];
}

export class CreateFinanceAccountDto extends ClientRequestDto {
  @ApiProperty({ example: 'Revolut' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(FINANCE_ACCOUNT_NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ enum: FinanceAccountType })
  @IsEnum(FinanceAccountType)
  type: FinanceAccountType;

  // Money sitting in the account (not counting holdings). Can be negative.
  @ApiPropertyOptional({ example: 125000 })
  @IsOptional()
  @IsInt()
  @Min(-MAX_AMOUNT_CENTS)
  @Max(MAX_AMOUNT_CENTS)
  balanceCents?: number;

  // null = settings currency.
  @ApiPropertyOptional({ enum: FINANCE_CURRENCIES, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsIn(FINANCE_CURRENCIES)
  currency?: string | null;
}

export class UpdateFinanceAccountDto extends PartialType(
  OmitType(CreateFinanceAccountDto, CLIENT_REQUEST_FIELD),
) {}

// Undo deleting an account: recreates it and relinks what was left without an account.
export class RestoreFinanceAccountDto extends CreateFinanceAccountDto {
  @ApiPropertyOptional({ type: [String], maxItems: MAX_FINANCE_RELINK_IDS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_FINANCE_RELINK_IDS)
  @IsUUID(undefined, { each: true })
  entryIds?: string[];

  @ApiPropertyOptional({ type: [String], maxItems: MAX_FINANCE_RELINK_IDS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_FINANCE_RELINK_IDS)
  @IsUUID(undefined, { each: true })
  holdingIds?: string[];
}

// Holding: send `quantity` OR `investedCents` (never both).
// With investedCents the quantity = investedCents / price (priceCents or the
// current provider quote).
export class CreateFinanceHoldingDto extends ClientRequestDto {
  @ApiProperty({ example: 'VWCE.DE' })
  @Transform(upperTrim)
  @IsString()
  @MaxLength(QUOTE_SYMBOL_MAX_LENGTH)
  @Matches(QUOTE_SYMBOL_PATTERN, { message: 'symbol is not valid.' })
  symbol: string;

  // Empty = the symbol itself.
  @ApiPropertyOptional({ example: 'Vanguard FTSE All-World' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(FINANCE_HOLDING_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  accountId?: string | null;

  // Texto decimal, ate 6 casas (ex.: "0.666152").
  @ApiPropertyOptional({ example: '0.666152' })
  @IsOptional()
  @IsString()
  @Matches(QUANTITY_PATTERN, { message: 'quantity must be a decimal number.' })
  quantity?: string;

  @ApiPropertyOptional({ example: 11218 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  investedCents?: number;

  // Price of one unit, if the person knows it. Without this the quote is used.
  @ApiPropertyOptional({ example: 16840 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  priceCents?: number;

  // How much it cost in total. With investedCents that value is the default.
  @ApiPropertyOptional({ example: 11218, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_CENTS)
  costBasisCents?: number | null;
}

export class UpdateFinanceHoldingDto extends PartialType(
  OmitType(CreateFinanceHoldingDto, [
    'symbol',
    ...CLIENT_REQUEST_FIELD,
  ] as const),
) {}

export class FinanceAnalyticsQueryDto {
  @ApiPropertyOptional({ enum: ANALYTICS_GRANULARITIES })
  @IsOptional()
  @IsIn(ANALYTICS_GRANULARITIES)
  granularity?: AnalyticsGranularity;

  @ApiPropertyOptional({ example: '2026-05-01' })
  @IsOptional()
  @IsRealDateKey({ message: DATE_MESSAGE('from') })
  from?: string;

  // Inclusive.
  @ApiPropertyOptional({ example: '2026-10-31' })
  @IsOptional()
  @IsRealDateKey({ message: DATE_MESSAGE('to') })
  to?: string;
}

export class FinanceSummaryQueryDto {
  @ApiProperty({ example: '2026-05', description: 'Month, YYYY-MM.' })
  @Matches(FINANCE_MONTH_PATTERN, {
    message: 'month must be formatted YYYY-MM.',
  })
  month!: string;
}

export class CreateFinanceGoalDto extends ClientRequestDto {
  @ApiProperty({ enum: FinanceGoalKind })
  @IsEnum(FinanceGoalKind)
  kind: FinanceGoalKind;

  @ApiProperty({ example: 'Portatil novo' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(FINANCE_GOAL_NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ example: 90000 })
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_CENTS)
  targetCents: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_CENTS)
  savedCents?: number;

  @ApiPropertyOptional({ example: '2027-06-30', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsRealDateKey()
  @Matches(DATE_KEY_PATTERN, {
    message: 'deadline must be formatted YYYY-MM-DD.',
  })
  deadline?: string | null;

  // How much the person plans to set aside per month. null = uses the suggestion.
  @ApiPropertyOptional({ example: 15000, nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_CENTS)
  monthlyPlanCents?: number | null;
}

export class UpdateFinanceGoalDto extends PartialType(
  OmitType(CreateFinanceGoalDto, CLIENT_REQUEST_FIELD),
) {}
