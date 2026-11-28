import ColorDot from '../UI/ColorDot';
import type { StudyPlanSuggestion } from '../../types/models';

interface StudyBlockTitleProps {
  block: Pick<StudyPlanSuggestion, 'kind' | 'taskTitle' | 'areaName' | 'areaColorHex'>;
  className?: string;
}

// Title of a study block with the Area (course) name in front. Review
// blocks are already called "Review: <cadeira>", so they do not repeat.
// Shared by "Study blocks for today" (Focus) and the plan list.
export default function StudyBlockTitle({ block, className = '' }: StudyBlockTitleProps) {
  const showArea = block.kind !== 'review' && Boolean(block.areaName);
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      {showArea && (
        <>
          {block.areaColorHex && <ColorDot size="xs" color={block.areaColorHex} />}
          {/* Shrinks faster than the task title (shrink-[3]) but only
              when space is missing: before, a 45% max-w cut the name even
              with the line half empty. */}
          <span title={block.areaName ?? undefined} className="min-w-0 shrink-[3] truncate text-neutral-400">
            {block.areaName}
          </span>
          <span aria-hidden="true" className="shrink-0 text-neutral-600">
            ·
          </span>
        </>
      )}
      <span title={block.taskTitle} className="min-w-16 truncate">
        {block.taskTitle}
      </span>
    </span>
  );
}
