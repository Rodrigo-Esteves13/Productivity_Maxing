import { useEffect, useState } from 'react';
import { predictTaskDuration } from '../api/predictionService';
import type { DurationPrediction } from '../api/predictionService';
import { isRequestCanceled } from '../lib/abortable';
import type { Difficulty } from '../types/models';

const DEBOUNCE_MS = 500;

interface UseDurationPredictionArgs {
  type: string;
  academicType: string;
  difficulty: string;
  weightPercentage: string;
  taskId?: string;
  // Chosen area: the backend uses the average time in that course (without
  // this the estimate always fell to the global average).
  areaId?: string;
}

// Debounced so that quickly changing Type/Difficulty/Weight while filling
// the form does not fire one request per keystroke - same logic as any
// "search as you type" field, just done by hand instead of pulling in a
// dependency only for this. A request still in flight is cancelled when the
// values change again, so a late response never overwrites the most recent
// result.
export function useDurationPrediction({
  type,
  academicType,
  difficulty,
  weightPercentage,
  taskId,
  areaId,
}: UseDurationPredictionArgs) {
  const [prediction, setPrediction] = useState<DurationPrediction | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!type || !difficulty) {
      setPrediction(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsLoading(true);
      predictTaskDuration(
        {
          type,
          academicType: academicType || undefined,
          difficulty: difficulty as Difficulty,
          weightPercentage: weightPercentage ? parseFloat(weightPercentage) : undefined,
          taskId,
          areaId: areaId || undefined,
        },
        controller.signal,
      )
        .then((result) => {
          setPrediction(result);
          setIsLoading(false);
        })
        .catch((caught: unknown) => {
          if (isRequestCanceled(caught)) return;
          setPrediction(null);
          setIsLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [type, academicType, difficulty, weightPercentage, taskId, areaId]);

  return { prediction, isLoading };
}
