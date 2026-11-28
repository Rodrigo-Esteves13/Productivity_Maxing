import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import TaskBoard from './TaskBoard';
import TaskMatrix from './TaskMatrix';
import TaskTimeline from './TaskTimeline';
import { TaskSelectionContext } from '../../context/taskSelectionContext';
import type { Task } from '../../types/models';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({
    lang: 'en',
    t: (key: string, vars?: Record<string, unknown>) => `${key} ${Object.values(vars ?? {}).join(' ')}`.trim(),
  }),
}));
vi.mock('../../hooks/useEnumLabel', () => ({ useEnumLabel: () => (value: string) => value }));

const task = {
  id: 't1',
  title: 'Essay',
  date: new Date().toISOString(),
  dateCertainty: 'EXACT',
  progressStatus: 'NOT_STARTED',
  subtasks: [],
  tags: [],
} as unknown as Task;
const noop = () => {};

const render = (view: ReactElement, selected: string[]) =>
  renderToStaticMarkup(
    <TaskSelectionContext.Provider
      value={{ selectedIds: new Set(selected), toggleSelect: noop, toggleSelectMany: noop }}
    >
      {view}
    </TaskSelectionContext.Provider>,
  );

const board = <TaskBoard tasks={[task]} statuses={['NOT_STARTED']} onSelect={noop} onChangeStatus={noop} />;

describe('selection in the board, matrix and timeline', () => {
  it.each([
    ['board', board, 'f8Bulk.selectShownIn NOT_STARTED 1'],
    ['matrix', <TaskMatrix key="matrix" tasks={[task]} onSelect={noop} />, 'f7Tasks.selectShown 1'],
    ['timeline', <TaskTimeline key="timeline" tasks={[task]} onSelect={noop} />, 'f7Tasks.selectShown 1'],
  ])('renders labelled checkboxes in the %s', (_view, element, selectShown) => {
    const html = render(element, ['t1']);
    expect(html).toContain('aria-label="ui.selectTaskNamed Essay"');
    expect(html).toContain(selectShown);
    // The task and "select all shown".
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(2);
  });

  it('allows dragging on the board only while nothing is selected', () => {
    expect(render(board, [])).toContain('draggable="true"');
    expect(render(board, ['t1'])).toContain('draggable="false"');
  });

  it('renders no checkbox without a selection provider', () => {
    expect(renderToStaticMarkup(board)).not.toContain('type="checkbox"');
  });
});
