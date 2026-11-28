export type PredictionMethod =
  'insufficient_data' | 'linear_regression' | 'mlp';

export interface DurationPrediction {
  // null when method = 'insufficient_data': there is no suggestion to give
  // yet, the frontend should treat this as "no prediction", not
  // as "prediction of 0 minutes".
  predictedMinutes: number | null;
  // Interval of ~80% (the actual falls here 8 times in 10, based on
  // history). null without a prediction or without measurable dispersion.
  rangeMinutes: { low: number; high: number } | null;
  // Tasks left out of training for having an absurd duration
  // (typically a forgotten running session).
  trimmedSamples: number;
  method: PredictionMethod;
  // How many completed tasks (with recorded study time) went into
  // training the returned model. Used by the frontend to explain the
  // suggestion ("based on 23 tasks") and for the "N left until the
  // next phase" text.
  sampleSize: number;
  // Only filled when the request includes taskId and that task already has at
  // least one finished StudySession: actual sum of those sessions, not a
  // prediction. null when there are no sessions (or when no taskId came).
  actualMinutes: number | null;
}

// Powers EstimationAccuracyCard.tsx on the Dashboard - a step back from
// PredictionService's own model (which SUGGESTS a duration going
// forward) to instead ask "historically, how good were Rodrigo's own
// manual estimates". Only tasks with BOTH estimatedMinutes set AND at
// least one finished StudySession logged count - see
// PredictionService.getEstimationAccuracy.
export interface EstimationAccuracy {
  sampleSize: number;
  // Mean of |actual-estimated|/estimated, as a percentage - 0 would mean
  // every estimate landed exactly on the real time. null when
  // sampleSize is 0 (nothing to compute yet).
  avgAbsPercentError: number | null;
  avgEstimatedMinutes: number | null;
  avgActualMinutes: number | null;
  // Within ESTIMATION_ACCURACY_TOLERANCE_PCT of the real time either way.
  accurateCount: number;
  // estimated meaningfully higher than actual (task took less time than
  // guessed).
  overestimatedCount: number;
  // estimated meaningfully lower than actual (task took more time than
  // guessed).
  underestimatedCount: number;
}
