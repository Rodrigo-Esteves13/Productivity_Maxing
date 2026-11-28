import {
  IsBoolean,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  IsDateString,
  IsArray,
  IsNumber,
  IsInt,
  IsEnum,
  IsIn,
  IsHexColor,
  IsUrl,
  Min,
  Max,
  MaxLength,
  ValidateNested,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { NotebookEntryType } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsStringMatrix } from './is-string-matrix.validator';
import { NOTEBOOK_CLASS_NUMBER_MAX } from '../notebook.constants';

// A point of a stroke. `pressure` is optional (not every mouse/touchpad
// reports pressure, only pens/pressure sensitive screens) and is never used
// for anything in the backend, it just passes straight to the frontend to redraw the
// stroke with the same variable thickness it had when drawn.
export class StrokePointDto {
  @ApiProperty({ example: 120.5 })
  @IsNumber()
  x: number;

  @ApiProperty({ example: 340.2 })
  @IsNumber()
  y: number;

  @ApiPropertyOptional({ example: 0.8 })
  @IsOptional()
  @IsNumber()
  pressure?: number;
}

// A full stroke (from pointerdown to pointerup). Stored as vector, not
// rasterized, see the comment on NotebookEntry.drawingStrokes in the schema.
export class StrokeDto {
  @ApiProperty({ type: [StrokePointDto] })
  @IsArray()
  // A very long stroke (continuous scribble without lifting the mouse) easily
  // exceeds thousands of points. With no limit at all, a malicious client
  // could send a "stroke" with millions of points just to bloat the JSONB.
  @ArrayMaxSize(20000)
  @ValidateNested({ each: true })
  @Type(() => StrokePointDto)
  points: StrokePointDto[];

  @ApiProperty({ example: '#7C3AED' })
  @IsHexColor()
  color: string;

  @ApiProperty({ example: 2.5 })
  @IsNumber()
  @Min(0.5)
  width: number;
}

// Limits of a notebook table. Must match MAX_TABLE_ROWS and
// MAX_TABLE_COLS in notebookEntryConfig.ts (frontend).
const TABLE_MAX_ROWS = 30;
const TABLE_MAX_COLS = 12;
const TABLE_MAX_CELL_LENGTH = 500;

// A structured table inside an entry. `rows` is a text matrix
// (rows x columns), exactly as the frontend sends and reads it (see
// NotebookTable in types/models.ts). Previously this DTO expected
// `rows: [{ cells: [...] }]`, a format the frontend never sent, and
// because of that any entry with a table failed validation on save.
// `id` is generated in the frontend (crypto.randomUUID()) only to serve as
// key/reference while editing; the backend stores it as received.
export class NotebookTableDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty({
    // Text matrix (rows x columns); Swagger does not accept [[String]].
    type: 'array',
    items: { type: 'array', items: { type: 'string' } },
    example: [
      ['Router', 'GigabitEthernet0/0', '192.168.1.1'],
      ['Switch', 'FastEthernet0/1', ''],
    ],
  })
  @IsStringMatrix({
    maxRows: TABLE_MAX_ROWS,
    maxCols: TABLE_MAX_COLS,
    maxCellLength: TABLE_MAX_CELL_LENGTH,
  })
  rows: string[][];
}

// Seven types for now, the most common requests in networking notes
// (see NETWORKING_SNIPPETS in the frontend). New types are just added to
// this list + the respective drawing in canvasShapeDefs.ts, nothing else changes.
const CANVAS_SHAPE_TYPES = [
  'router',
  'switch',
  'firewall',
  'server',
  'pc',
  'cloud',
  'ap',
] as const;

// A positionable shape on the canvas (router/switch/etc.). Unlike
// Stroke (freehand, immutable once drawn), this has
// its own position/size that the frontend lets you drag and resize
// after placing. x/y without Min/Max on purpose (same criterion as
// StrokePointDto above, it is the same surface/coordinates); width/height
// have limits because they directly control the render cost.
export class CanvasShapeDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty({ enum: CANVAS_SHAPE_TYPES })
  @IsIn(CANVAS_SHAPE_TYPES)
  type: (typeof CANVAS_SHAPE_TYPES)[number];

  @ApiProperty({ example: 120 })
  @IsNumber()
  x: number;

  @ApiProperty({ example: 80 })
  @IsNumber()
  y: number;

  @ApiProperty({ example: 96 })
  @IsNumber()
  @Min(20)
  @Max(400)
  width: number;

  @ApiProperty({ example: 72 })
  @IsNumber()
  @Min(20)
  @Max(400)
  height: number;

  @ApiProperty({ example: 'R1' })
  @IsString()
  @MaxLength(40)
  label: string;
}

// No real FK to CanvasShapeDto on purpose (this is a JSON blob, not a
// relational table): fromShapeId/toShapeId only need to match
// an id present in canvasShapes for the connection to be drawn; if
// they do not match (shape deleted outside this flow, for example),
// the frontend simply does not draw the connection, it is not a validation error.
export class CanvasLinkDto {
  @ApiProperty({ example: 'e5f6...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty({ example: 'a1b2c3d4-...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  fromShapeId: string;

  @ApiProperty({ example: 'b2c3d4e5-...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  toShapeId: string;

  @ApiProperty({ example: 'Gi0/0' })
  @IsString()
  @MaxLength(40)
  label: string;
}

// Free text label on the canvas: x/y without Min/Max (same criterion as
// StrokePointDto/CanvasShapeDto above); text limited to 300 chars, it is a
// short label over the drawing, not a notes field (that already exists
// in textContent). fontSize/color optional: entries created before
// this feature do not have them, the frontend applies a default on read.
export class CanvasTextDto {
  @ApiProperty({ example: 'f7a8...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty({ example: 200 })
  @IsNumber()
  x: number;

  @ApiProperty({ example: 100 })
  @IsNumber()
  y: number;

  @ApiProperty({ example: 'VLAN 10 - Sales' })
  @IsString()
  @MaxLength(300)
  text: string;

  @ApiPropertyOptional({ example: 14 })
  @IsOptional()
  @IsNumber()
  @Min(8)
  @Max(72)
  fontSize?: number;

  @ApiPropertyOptional({ example: '#1C1C1E' })
  @IsOptional()
  @IsHexColor()
  color?: string;
}

// A link stored separately from textContent, so it does not have to be written in
// the middle of the notes. `url` must be explicit http(s). Without that, a
// "link" could be a `javascript:...` that executed on click, since the
// frontend shows this as a real <a href>.
export class UsefulLinkDto {
  @ApiProperty({ example: 'c4d5...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty({ example: 'Course syllabus' })
  @IsString()
  @MaxLength(120)
  label: string;

  @ApiProperty({ example: 'https://example.com/syllabus.pdf' })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2000)
  url: string;
}

export class CreateNotebookEntryDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  @IsUUID()
  areaId: string;

  @ApiPropertyOptional({
    example: 'a1b2c3d4-...',
    description:
      'ClassOccurrence detected as "happening now" when the entry was started (see GET /notebook/detect-class). Omit if there was no match.',
  })
  @IsOptional()
  @IsUUID()
  classOccurrenceId?: string;

  @ApiProperty({ example: 'Aula 12 de quinta, 18/09' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({
    enum: NotebookEntryType,
    default: NotebookEntryType.NOTE,
    description: 'NOTE (free note), STUDY (study session) or CLASS (class).',
  })
  @IsOptional()
  @IsEnum(NotebookEntryType)
  entryType?: NotebookEntryType;

  @ApiPropertyOptional({
    example: 12,
    description:
      'Only meaningful when entryType is CLASS. Never auto-computed server-side - the frontend suggests the next number (max classNumber already used in this area + 1) and the user can always override it, including reusing the same number across two entries when one physical class covered two different subjects.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(NOTEBOOK_CLASS_NUMBER_MAX)
  classNumber?: number;

  @ApiPropertyOptional({
    example: 'Today we covered normalization up to 3NF...',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  textContent?: string;

  @ApiPropertyOptional({ type: [StrokeDto] })
  @IsOptional()
  @IsArray()
  // A real class notebook easily has hundreds of strokes; 5000 gives
  // a wide margin without letting the payload grow completely unchecked.
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => StrokeDto)
  drawingStrokes?: StrokeDto[];

  @ApiPropertyOptional({ type: [NotebookTableDto] })
  @IsOptional()
  @IsArray()
  // Few tables per entry is the real use case (1-3); 20 gives margin
  // without allowing the JSONB to bloat.
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => NotebookTableDto)
  tables?: NotebookTableDto[];

  @ApiPropertyOptional({ type: [CanvasShapeDto] })
  @IsOptional()
  @IsArray()
  // A reasonable network diagram does not exceed this. 200 gives a wide margin
  // without letting the JSONB grow unchecked.
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CanvasShapeDto)
  canvasShapes?: CanvasShapeDto[];

  @ApiPropertyOptional({ type: [CanvasLinkDto] })
  @IsOptional()
  @IsArray()
  // More generous than canvasShapes (a dense diagram has more connections
  // than shapes), but still a sensible limit to avoid bloating the JSONB.
  @ArrayMaxSize(400)
  @ValidateNested({ each: true })
  @Type(() => CanvasLinkDto)
  canvasLinks?: CanvasLinkDto[];

  @ApiPropertyOptional({ type: [CanvasTextDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(150)
  @ValidateNested({ each: true })
  @Type(() => CanvasTextDto)
  canvasTexts?: CanvasTextDto[];

  @ApiPropertyOptional({ type: [UsefulLinkDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => UsefulLinkDto)
  usefulLinks?: UsefulLinkDto[];

  @ApiPropertyOptional({
    example: 900,
    description:
      'Height (in viewBox units, width stays fixed at 800) of the whiteboard canvas. Lets a user who runs out of drawing space grow it instead of splitting the lesson into two entries.',
  })
  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(4000)
  canvasHeight?: number;

  @ApiProperty({ example: '2026-09-18T00:00:00.000Z' })
  @IsDateString()
  date: string;
}

// Same as create, but everything optional (partial PATCH) and without areaId: changing
// course has its own route (PATCH entries/:id/area, MoveNotebookEntryDto), so that
// auto save can never move an entry.
export class UpdateNotebookEntryDto {
  @ApiPropertyOptional({ example: 'Aula 12 de quinta, 18/09' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ enum: NotebookEntryType })
  @IsOptional()
  @IsEnum(NotebookEntryType)
  entryType?: NotebookEntryType;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(NOTEBOOK_CLASS_NUMBER_MAX)
  classNumber?: number;

  @ApiPropertyOptional({
    example: 'Today we covered normalization up to 3NF...',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  textContent?: string;

  @ApiPropertyOptional({ type: [StrokeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => StrokeDto)
  drawingStrokes?: StrokeDto[];

  @ApiPropertyOptional({ type: [NotebookTableDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => NotebookTableDto)
  tables?: NotebookTableDto[];

  @ApiPropertyOptional({ type: [CanvasShapeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CanvasShapeDto)
  canvasShapes?: CanvasShapeDto[];

  @ApiPropertyOptional({ type: [CanvasLinkDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(400)
  @ValidateNested({ each: true })
  @Type(() => CanvasLinkDto)
  canvasLinks?: CanvasLinkDto[];

  @ApiPropertyOptional({ type: [CanvasTextDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(150)
  @ValidateNested({ each: true })
  @Type(() => CanvasTextDto)
  canvasTexts?: CanvasTextDto[];

  @ApiPropertyOptional({ type: [UsefulLinkDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => UsefulLinkDto)
  usefulLinks?: UsefulLinkDto[];

  @ApiPropertyOptional({ example: 900 })
  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(4000)
  canvasHeight?: number;

  @ApiPropertyOptional({ example: '2026-09-18T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'Hide this entry from friends who can read your notes for this subject.',
  })
  @IsOptional()
  @IsBoolean()
  privateFromFriends?: boolean;

  @ApiPropertyOptional({
    example: '2026-09-18T10:31:02.123Z',
    description:
      'updatedAt of the version being edited. If the entry changed since, nothing is saved and the API answers 409 with the current entry.',
  })
  @IsOptional()
  @IsDateString()
  baseUpdatedAt?: string;
}
