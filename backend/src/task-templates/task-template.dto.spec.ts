import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { SaveTaskTemplateDto } from './dto/task-template.dto';
import {
  TEMPLATE_CHECKLIST_MAX_LENGTH,
  TEMPLATE_NAME_MAX_LENGTH,
  TEMPLATE_TEXT_MAX_LENGTH,
} from './task-templates.constants';

// Like the global ValidationPipe (transform + whitelist + forbidNonWhitelisted).
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const META: ArgumentMetadata = { type: 'body', metatype: SaveTaskTemplateDto };

const DATA = {
  fields: {
    title: 'Lab',
    type: 'ACADEMICO',
    academicType: 'FREQUENCIA',
    difficulty: 'MEDIUM',
    effort: 'HEAVY',
    priority: 'HIGH',
    areaId: 'a1',
    topics: 't',
    referenceLink: 'moodle',
    notes: 'n',
    targetGrade: '16',
    weightPercentage: '25.5',
    estimatedMinutes: '90',
  },
  checklist: 'Read\nSubmit',
  recurrence: { frequency: 'WEEKLY', interval: '2' },
};

const run = (body: unknown) =>
  pipe.transform(body, META) as Promise<SaveTaskTemplateDto>;
const withData = (data: unknown) => run({ name: 'Lab', data });

describe('SaveTaskTemplateDto', () => {
  it('accepts everything the frontend stores and trims the name', async () => {
    const dto = await run({ name: '  Lab  ', data: DATA, overwrite: true });
    expect(dto.name).toBe('Lab');
    expect(JSON.parse(JSON.stringify(dto.data))).toEqual(DATA);
  });

  it('accepts an empty template', async () => {
    await expect(
      withData({
        fields: {},
        checklist: '',
        recurrence: { frequency: '', interval: '' },
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    ['blank name', { name: '   ', data: DATA }],
    [
      'long name',
      { name: 'x'.repeat(TEMPLATE_NAME_MAX_LENGTH + 1), data: DATA },
    ],
    ['no data', { name: 'Lab' }],
    ['data as array', { name: 'Lab', data: [DATA] }],
    ['unknown top key', { name: 'Lab', data: DATA, userId: 'other' }],
  ])('rejects %s', async (_, body) => {
    await expect(run(body)).rejects.toBeDefined();
  });

  it.each([
    ['unknown data key', { ...DATA, extra: 1 }],
    ['unknown field', { ...DATA, fields: { date: '2026-01-01' } }],
    ['non string field', { ...DATA, fields: { title: 1 } }],
    ['null field', { ...DATA, fields: { title: null } }],
    ['fields as array', { ...DATA, fields: [] }],
    ['missing fields', { ...DATA, fields: undefined }],
    [
      'long field',
      { ...DATA, fields: { notes: 'x'.repeat(TEMPLATE_TEXT_MAX_LENGTH + 1) } },
    ],
    ['NUL character', { ...DATA, fields: { title: 'a\u0000b' } }],
    [
      'long checklist',
      { ...DATA, checklist: 'x'.repeat(TEMPLATE_CHECKLIST_MAX_LENGTH + 1) },
    ],
    [
      'unknown frequency',
      { ...DATA, recurrence: { frequency: 'HOURLY', interval: '1' } },
    ],
    ['missing recurrence', { ...DATA, recurrence: undefined }],
  ])('rejects %s', async (_, data) => {
    await expect(withData(data)).rejects.toBeDefined();
  });
});
