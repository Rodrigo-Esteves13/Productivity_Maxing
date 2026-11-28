// Priorities, task types and academic subtypes come from admin managed
// catalogs (/task-types), with the label stored in English. The ones the seeds
// create (backend/prisma/scripts/seed-priorities.ts and seed-task-types.ts) are
// translated while the admin has not renamed them; a new or renamed item
// shows exactly the text the admin wrote.
const SEEDED_LABELS = {
  priority: {
    LOW: 'Low',
    MEDIUM: 'Medium',
    HIGH: 'High',
  },
  taskType: {
    ACADEMICO: 'Academic',
    HABITO: 'Habit',
    PROJETO: 'Project',
    EVENTO: 'Event',
    TRABALHO: 'Job',
    TAREFA_SIMPLES: 'Simple Task',
    OTHER: 'Other',
  },
  academicType: {
    FREQUENCIA: 'Test',
    TRABALHO_PRATICO: 'Practical Assignment',
    TAREFA_SECUNDARIA: 'Secondary Task',
  },
} satisfies Record<string, Record<string, string>>;

export type CatalogKind = keyof typeof SEEDED_LABELS;

/** i18n key of the item if it is a seeded one with the original name; otherwise null. */
export function seededCatalogKey(
  kind: CatalogKind,
  key: string,
  label: string | null | undefined,
): string | null {
  const seeded: Record<string, string> = SEEDED_LABELS[kind];
  if (!Object.hasOwn(seeded, key)) return null;
  return !label || label === seeded[key] ? `${kind}.${key}` : null;
}
