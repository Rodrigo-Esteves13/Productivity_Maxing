import { useEffect, useMemo, useRef, useState } from 'react';
import type { GradeComponent } from '../types/models';
import { getGradeComponents } from '../api/gradeComponentsService';
import { useAcademic } from '../context/useAcademic';
import { usePlanMode } from './usePlanMode';
import { useDomainVersion } from './useDomainVersion';
import type { DataDomain } from '../lib/domainEvents';

const COMPONENT_DOMAINS: readonly DataDomain[] = ['grades'];

// Grade components (seminars, participation...) of ALL courses of the active
// period, or of all periods in the aggregated view. Fails silently: without
// this the card keeps working with tasks only.
export function usePeriodGradeComponents(): GradeComponent[] {
  const { activePeriod, isViewingAllPeriods, isViewingAllPrograms } = useAcademic();
  const [components, setComponents] = useState<GradeComponent[]>([]);
  // A grade saved elsewhere reads again silently.
  const version = useDomainVersion(COMPONENT_DOMAINS);
  // Period of the shown components: a failed reread of the same period keeps
  // them instead of emptying them.
  const loadedForRef = useRef<string | null>(null);
  const periodId = isViewingAllPeriods || isViewingAllPrograms ? undefined : activePeriod?.id;
  const isWaitingForPeriod = !isViewingAllPeriods && !isViewingAllPrograms && !activePeriod;

  useEffect(() => {
    if (isWaitingForPeriod) return;
    let cancelled = false;
    const loadKey = periodId ?? '';
    getGradeComponents({ periodId })
      .then((data) => {
        if (cancelled) return;
        loadedForRef.current = loadKey;
        setComponents(data);
      })
      .catch(() => {
        if (!cancelled && loadedForRef.current !== loadKey) setComponents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [periodId, isWaitingForPeriod, version]);

  // Dashboard plan mode: missing entries get the median.
  const { planComponents } = usePlanMode();
  return useMemo(() => planComponents(components), [planComponents, components]);
}
