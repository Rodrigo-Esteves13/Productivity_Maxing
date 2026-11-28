import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PredictDurationDto } from './dto/predict-duration.dto';
import { PREDICTION_MODEL_CACHE_MAX_USERS } from './prediction.constants';
import { DIFFICULTY_WEIGHT } from '../common/difficulty-weight.util';
import {
  fitScaler,
  applyScaler,
  invertScaler,
  solveOls,
} from './prediction-math.util';
import type { Scaler } from './prediction-math.util';
import { trainMlp } from './prediction-mlp.util';
import {
  hasStudyTimeWhere,
  resolveFocusedStudyMinutes,
  resolveStudyMinutes,
  sumSessionMinutes,
} from '../common/session-minutes.util';
import {
  NEUTRAL_INTERVAL,
  computeRatioInterval,
  keepIndicesWithoutUpperOutliers,
} from './prediction-stats.util';
import type { RatioInterval } from './prediction-stats.util';
import {
  loadAggregatedTaskSessions,
  recentHistoryWhere,
} from './task-study-time.loader';
import type {
  DurationPrediction,
  PredictionMethod,
  EstimationAccuracy,
} from './prediction.types';

// Below this, not even linear regression is attempted: 10 samples are not enough
// for 5 coefficients (bias + 4 features) without almost certain overfitting,
// even with the Ridge regularization in prediction-math.util.ts.
const MIN_SAMPLES_FOR_REGRESSION = 10;
// From here on the MLP replaces linear regression. With few
// dozens of samples a network does not have enough data to beat
// a simple regression, and training it only added latency with no gain.
const MIN_SAMPLES_FOR_MLP = 50;
// The cached model is only retrained when the number of training samples
// grew by at least this since the last training (or when the ideal method
// changed, see getOrTrainModel). Invalidated by new sample count
// instead of time, as agreed with Rodrigo.
const RETRAIN_SAMPLE_DELTA = 5;
// Smooths the mean actual duration per TaskType (target encoding) toward
// the global mean, weighted by how many tasks of that type already
// exist. Without this, a type with 1-2 training tasks would get a
// "mean" that is basically the very value to predict, an
// artificially strong signal that does not generalize.
const TYPE_AVERAGE_SMOOTHING_K = 3;
// Same as the previous one, but per Area (the subject): a "heavy" course
// tends to demand more time whatever the task type, and TaskType
// alone does not capture that. K larger than the type one because there are more Areas than
// types, each with fewer tasks.
const AREA_AVERAGE_SMOOTHING_K = 4;
// Floor of the prediction used to compute ratios and intervals (avoids
// divisions by values ~0 or negative from a badly behaved regression).
const MIN_PREDICTED_MINUTES = 5;
// Within this (in either direction) counts as "accurate estimate" in
// getEstimationAccuracy. Without some margin, practically no
// manual estimate would match to the minute and accurateCount would always be
// ~0, which says nothing useful to Rodrigo.
const ESTIMATION_ACCURACY_TOLERANCE_PCT = 20;
// Calibration of manual estimates: only COMPLETED tasks enter (in an
// ongoing task the actual time is still incomplete and would pull the factor
// down) and only with a sample large enough not to be noise.
const MIN_SAMPLES_FOR_CALIBRATION = 3;
// A factor outside this almost certainly comes from strange data (e.g. a
// forgotten running session), not from a real estimation bias.
const CALIBRATION_FACTOR_MIN = 0.5;
const CALIBRATION_FACTOR_MAX = 2.5;
const CALIBRATION_DECIMALS = 100;

// Scalars only: the study time of each task comes summed from Postgres
// (loadAggregatedTaskSessions), not from nested sessions.
const TRAINING_SELECT = {
  id: true,
  taskTypeId: true,
  areaId: true,
  difficulty: true,
  weightPercentage: true,
  estimatedMinutes: true,
  recalledStudyMinutes: true,
} satisfies Prisma.TaskSelect;

type TrainingTask = Prisma.TaskGetPayload<{ select: typeof TRAINING_SELECT }>;

interface TrainingRow {
  taskTypeId: string;
  areaId: string;
  difficulty: keyof typeof DIFFICULTY_WEIGHT;
  weightPercentage: number | null;
  estimatedMinutes: number | null;
  actualMinutes: number;
}

interface CachedModel {
  method: 'linear_regression' | 'mlp';
  trainedAtSampleSize: number;
  featureScalers: Scaler[];
  targetScaler: Scaler | null; // only for 'mlp'
  typeAverages: Map<string, number>;
  areaAverages: Map<string, number>;
  interval: RatioInterval;
  trimmedSamples: number;
  globalMeanActualMinutes: number;
  predict: (rawFeatures: number[]) => number;
}

interface ModelResult {
  method: PredictionMethod;
  sampleSize: number;
  typeAverages: Map<string, number>;
  areaAverages: Map<string, number>;
  interval: RatioInterval;
  trimmedSamples: number;
  globalMeanActualMinutes: number;
  predict: ((rawFeatures: number[]) => number) | null;
}

@Injectable()
export class PredictionService {
  private readonly logger = new Logger(PredictionService.name);

  // key = userId. See RETRAIN_SAMPLE_DELTA above for when it is
  // invalidated. It is lost on process restart, which is acceptable:
  // it is not the source of truth, it only saves retraining the model on each request.
  private readonly modelCache = new Map<string, CachedModel>();

  constructor(private readonly prisma: PrismaService) {}

  // LRU: the Map keeps insertion order; reinserting on hit puts the user at
  // the end, so the first is always the least used.
  private readCachedModel(userId: string): CachedModel | undefined {
    const model = this.modelCache.get(userId);
    if (!model) return undefined;
    this.modelCache.delete(userId);
    this.modelCache.set(userId, model);
    return model;
  }

  private writeCachedModel(userId: string, model: CachedModel): void {
    this.modelCache.delete(userId);
    this.modelCache.set(userId, model);
    for (const oldest of this.modelCache.keys()) {
      if (this.modelCache.size <= PREDICTION_MODEL_CACHE_MAX_USERS) return;
      this.modelCache.delete(oldest);
    }
  }

  async predictDuration(
    userId: string,
    dto: PredictDurationDto,
  ): Promise<DurationPrediction> {
    let ownedTask: {
      estimatedMinutes: number | null;
      areaId: string;
    } | null = null;
    if (dto.taskId) {
      const task = await this.prisma.task.findFirst({
        where: { id: dto.taskId, userId },
        select: { estimatedMinutes: true, areaId: true },
      });
      if (!task) {
        throw new NotFoundException(`Task not found or you don't have access.`);
      }
      ownedTask = task;
    }

    const taskTypeId = await this.resolveTaskTypeId(dto.type);
    const model = await this.getOrTrainModel(userId);

    const actualMinutes = dto.taskId
      ? await this.computeActualMinutesForTask(userId, dto.taskId)
      : null;

    if (model.method === 'insufficient_data' || !model.predict) {
      return {
        predictedMinutes: null,
        rangeMinutes: null,
        trimmedSamples: model.trimmedSamples,
        method: 'insufficient_data',
        sampleSize: model.sampleSize,
        actualMinutes,
      };
    }

    const rawFeatures = this.buildRawFeatures(
      {
        difficulty: dto.difficulty,
        weightPercentage: dto.weightPercentage ?? null,
        estimatedMinutes: ownedTask?.estimatedMinutes ?? null,
        taskTypeId,
        // For a task not yet created there is no Area: falls back to the global mean.
        areaId: ownedTask?.areaId ?? dto.areaId ?? null,
      },
      model,
    );

    const predictedRaw = model.predict(rawFeatures);
    const predictedMinutes = Math.max(0, Math.round(predictedRaw));

    return {
      predictedMinutes,
      rangeMinutes: this.toRange(predictedMinutes, model.interval),
      trimmedSamples: model.trimmedSamples,
      method: model.method,
      sampleSize: model.sampleSize,
      actualMinutes,
    };
  }

  /**
   * Multiplicative factor that corrects the bias of the manual estimates of the
   * user: sum of actual time / sum of estimated, over
   * completed tasks. 1.3 = usually takes 30% longer than estimated.
   * null while there is not a large enough sample. Sums instead of a mean
   * of ratios: a tiny task with an absurd ratio does not dominate the factor.
   * Only tasks within the PREDICTION_HISTORY_WINDOW_DAYS window (B-34).
   */
  async getCalibrationFactor(userId: string): Promise<number | null> {
    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        progressStatus: 'COMPLETED',
        estimatedMinutes: { gt: 0 },
        AND: [hasStudyTimeWhere(), recentHistoryWhere()],
      },
      select: {
        id: true,
        estimatedMinutes: true,
        recalledStudyMinutes: true,
      },
    });
    const sessionsByTask = await loadAggregatedTaskSessions(
      this.prisma,
      userId,
      tasks.map((task) => task.id),
    );

    let sumEstimated = 0;
    let sumActual = 0;
    let samples = 0;
    for (const task of tasks) {
      const actual = resolveStudyMinutes(
        sessionsByTask.get(task.id) ?? [],
        task.recalledStudyMinutes,
      );
      if (actual <= 0 || !task.estimatedMinutes) continue;
      sumEstimated += task.estimatedMinutes;
      sumActual += actual;
      samples += 1;
    }

    if (samples < MIN_SAMPLES_FOR_CALIBRATION || sumEstimated <= 0) return null;

    const raw = sumActual / sumEstimated;
    const clamped = Math.min(
      CALIBRATION_FACTOR_MAX,
      Math.max(CALIBRATION_FACTOR_MIN, raw),
    );
    return Math.round(clamped * CALIBRATION_DECIMALS) / CALIBRATION_DECIMALS;
  }

  /**
   * Batch duration prediction for the study plan: trains/reuses
   * the user model ONCE and predicts all requested tasks (instead
   * of N calls to predictDuration, each reloading the training
   * data). The caller has already filtered to tasks of the user.
   */
  async predictForTasks(
    userId: string,
    tasks: {
      id: string;
      taskTypeId: string;
      areaId: string;
      difficulty: keyof typeof DIFFICULTY_WEIGHT;
      weightPercentage: number | null;
    }[],
  ): Promise<{
    method: PredictionMethod;
    minutesByTaskId: Map<string, number>;
  }> {
    const minutesByTaskId = new Map<string, number>();
    if (tasks.length === 0) {
      return { method: 'insufficient_data', minutesByTaskId };
    }

    const model = await this.getOrTrainModel(userId);
    if (model.method === 'insufficient_data' || !model.predict) {
      return { method: model.method, minutesByTaskId };
    }

    for (const task of tasks) {
      const predicted = model.predict(
        this.buildRawFeatures(
          {
            difficulty: task.difficulty,
            weightPercentage: task.weightPercentage,
            estimatedMinutes: null, // no manual estimate: these are the ones to predict for
            taskTypeId: task.taskTypeId,
            areaId: task.areaId,
          },
          model,
        ),
      );
      if (Number.isFinite(predicted) && predicted > 0) {
        minutesByTaskId.set(task.id, Math.round(predicted));
      }
    }
    return { method: model.method, minutesByTaskId };
  }

  /**
   * Returns the cached model if it is still valid for the current method/sample
   * size, or trains a new one. Comparing `method` covers both
   * invalidation cases at once: grew enough since the
   * last training (RETRAIN_SAMPLE_DELTA) OR crossed one of the thresholds
   * (e.g. went from 9 to 10 samples). In that second case the freshly
   * computed "ideal" method already differs from the cached one, so
   * no separate check for "changed phase" is needed.
   */
  private async getOrTrainModel(userId: string): Promise<ModelResult> {
    const { rows, trimmedSamples } = await this.loadTrainingRows(userId);
    const sampleSize = rows.length;
    const method = this.decideMethod(sampleSize);

    if (method === 'insufficient_data') {
      return {
        method,
        sampleSize,
        typeAverages: new Map(),
        areaAverages: new Map(),
        interval: NEUTRAL_INTERVAL,
        trimmedSamples: 0,
        globalMeanActualMinutes: 0,
        predict: null,
      };
    }

    const cached = this.readCachedModel(userId);
    const isFresh =
      !!cached &&
      cached.method === method &&
      sampleSize - cached.trainedAtSampleSize < RETRAIN_SAMPLE_DELTA;

    if (isFresh && cached) {
      return {
        method: cached.method,
        sampleSize,
        typeAverages: cached.typeAverages,
        areaAverages: cached.areaAverages,
        interval: cached.interval,
        trimmedSamples: cached.trimmedSamples,
        globalMeanActualMinutes: cached.globalMeanActualMinutes,
        predict: cached.predict,
      };
    }

    const trained = await this.trainModel(
      method,
      rows,
      sampleSize,
      trimmedSamples,
    );
    this.writeCachedModel(userId, trained);

    return {
      method: trained.method,
      sampleSize,
      typeAverages: trained.typeAverages,
      areaAverages: trained.areaAverages,
      interval: trained.interval,
      trimmedSamples: trained.trimmedSamples,
      globalMeanActualMinutes: trained.globalMeanActualMinutes,
      predict: trained.predict,
    };
  }

  private decideMethod(
    sampleSize: number,
  ): 'insufficient_data' | 'linear_regression' | 'mlp' {
    if (sampleSize < MIN_SAMPLES_FOR_REGRESSION) return 'insufficient_data';
    if (sampleSize < MIN_SAMPLES_FOR_MLP) return 'linear_regression';
    return 'mlp';
  }

  private async trainModel(
    method: 'linear_regression' | 'mlp',
    rows: TrainingRow[],
    sampleSize: number,
    trimmedSamples: number,
  ): Promise<CachedModel> {
    const core = await this.trainCore(method, rows, sampleSize);

    // Interval from how much the actual deviated from the predicted in training.
    const predictions = rows.map((row) =>
      Math.max(
        MIN_PREDICTED_MINUTES,
        core.predict(this.buildRawFeatures(row, core)),
      ),
    );
    const interval = computeRatioInterval(
      rows.map((row) => row.actualMinutes),
      predictions,
    );

    return { ...core, interval, trimmedSamples };
  }

  // Features in the SAME order used in training and predictions. A single
  // function for both ends prevents training and prediction from diverging.
  private buildRawFeatures(
    input: {
      difficulty: keyof typeof DIFFICULTY_WEIGHT;
      weightPercentage: number | null;
      estimatedMinutes: number | null;
      taskTypeId: string;
      areaId: string | null;
    },
    model: Pick<
      CachedModel,
      'typeAverages' | 'areaAverages' | 'globalMeanActualMinutes'
    >,
  ): number[] {
    return [
      DIFFICULTY_WEIGHT[input.difficulty],
      input.weightPercentage ?? 0,
      input.estimatedMinutes ?? 0,
      model.typeAverages.get(input.taskTypeId) ?? model.globalMeanActualMinutes,
      (input.areaId ? model.areaAverages.get(input.areaId) : undefined) ??
        model.globalMeanActualMinutes,
    ];
  }

  private async trainCore(
    method: 'linear_regression' | 'mlp',
    rows: TrainingRow[],
    sampleSize: number,
  ): Promise<CachedModel> {
    const globalMeanActualMinutes =
      rows.reduce((sum, r) => sum + r.actualMinutes, 0) / rows.length;

    const typeAverages = this.computeSmoothedAverages(
      rows,
      (row) => row.taskTypeId,
      globalMeanActualMinutes,
      TYPE_AVERAGE_SMOOTHING_K,
    );
    const areaAverages = this.computeSmoothedAverages(
      rows,
      (row) => row.areaId,
      globalMeanActualMinutes,
      AREA_AVERAGE_SMOOTHING_K,
    );

    const rawFeatureRows = rows.map((r) =>
      this.buildRawFeatures(r, {
        typeAverages,
        areaAverages,
        globalMeanActualMinutes,
      }),
    );

    const featureScalers: Scaler[] = rawFeatureRows[0].map((_, col) =>
      fitScaler(rawFeatureRows.map((row) => row[col])),
    );
    const scaledFeatureRows = rawFeatureRows.map((row) =>
      row.map((value, col) => applyScaler(value, featureScalers[col])),
    );
    const targets = rows.map((r) => r.actualMinutes);

    if (method === 'linear_regression') {
      const X = scaledFeatureRows.map((row) => [1, ...row]);
      const beta = solveOls(X, targets);
      const predict = (rawFeatures: number[]) => {
        const scaled = rawFeatures.map((v, i) =>
          applyScaler(v, featureScalers[i]),
        );
        return beta[0] + scaled.reduce((sum, v, i) => sum + v * beta[i + 1], 0);
      };
      return {
        method: 'linear_regression',
        trainedAtSampleSize: sampleSize,
        featureScalers,
        targetScaler: null,
        typeAverages,
        areaAverages,
        interval: NEUTRAL_INTERVAL,
        trimmedSamples: 0,
        globalMeanActualMinutes,
        predict,
      };
    }

    // method === 'mlp'. tfjs-node has native bindings: if installation
    // in the deploy environment fails (see PREDICTION_SETUP.md), it falls back to
    // linear regression instead of breaking the request with a 500.
    try {
      const targetScaler = fitScaler(targets);
      const scaledTargets = targets.map((t) => applyScaler(t, targetScaler));
      const trained = await trainMlp(scaledFeatureRows, scaledTargets);
      const predict = (rawFeatures: number[]) => {
        const scaled = rawFeatures.map((v, i) =>
          applyScaler(v, featureScalers[i]),
        );
        return invertScaler(trained.predict(scaled), targetScaler);
      };
      return {
        method: 'mlp',
        trainedAtSampleSize: sampleSize,
        featureScalers,
        targetScaler,
        typeAverages,
        areaAverages,
        interval: NEUTRAL_INTERVAL,
        trimmedSamples: 0,
        globalMeanActualMinutes,
        predict,
      };
    } catch (error) {
      this.logger.warn(
        `MLP training failed (falling back to linear regression): ${(error as Error).message}`,
      );
      const X = scaledFeatureRows.map((row) => [1, ...row]);
      const beta = solveOls(X, targets);
      const predict = (rawFeatures: number[]) => {
        const scaled = rawFeatures.map((v, i) =>
          applyScaler(v, featureScalers[i]),
        );
        return beta[0] + scaled.reduce((sum, v, i) => sum + v * beta[i + 1], 0);
      };
      return {
        method: 'linear_regression',
        trainedAtSampleSize: sampleSize,
        featureScalers,
        targetScaler: null,
        typeAverages,
        areaAverages,
        interval: NEUTRAL_INTERVAL,
        trimmedSamples: 0,
        globalMeanActualMinutes,
        predict,
      };
    }
  }

  private computeSmoothedAverages(
    rows: TrainingRow[],
    keyOf: (row: TrainingRow) => string,
    globalMeanActualMinutes: number,
    smoothingK: number,
  ): Map<string, number> {
    const sumByKey = new Map<string, { sum: number; count: number }>();
    for (const row of rows) {
      const key = keyOf(row);
      const entry = sumByKey.get(key) ?? { sum: 0, count: 0 };
      entry.sum += row.actualMinutes;
      entry.count += 1;
      sumByKey.set(key, entry);
    }

    const averages = new Map<string, number>();
    for (const [key, { sum, count }] of sumByKey) {
      averages.set(
        key,
        (sum + smoothingK * globalMeanActualMinutes) / (count + smoothingK),
      );
    }
    return averages;
  }

  /**
   * User tasks with known study time (finished sessions, or the
   * approximate recalled time when there are no sessions), converted into
   * training rows. Tasks with no time at all never enter training, there is
   * no real label for them. Only tasks within the
   * PREDICTION_HISTORY_WINDOW_DAYS window (B-34): more recent sample and a cost
   * that does not grow with years of use.
   */
  private async loadTrainingRows(
    userId: string,
  ): Promise<{ rows: TrainingRow[]; trimmedSamples: number }> {
    const tasks: TrainingTask[] = await this.prisma.task.findMany({
      where: { userId, AND: [hasStudyTimeWhere(), recentHistoryWhere()] },
      select: TRAINING_SELECT,
    });
    const sessionsByTask = await loadAggregatedTaskSessions(
      this.prisma,
      userId,
      tasks.map((task) => task.id),
    );

    const rows: TrainingRow[] = [];
    for (const task of tasks) {
      // Training target = EFFECTIVE study (distracted minutes weigh less, see
      // FOCUS_WEIGHT_BY_RATING). Calibration and estimation accuracy
      // remain in wall clock time, further below.
      const actualMinutes = resolveFocusedStudyMinutes(
        sessionsByTask.get(task.id) ?? [],
        task.recalledStudyMinutes,
      );
      if (actualMinutes <= 0) continue;
      rows.push({
        taskTypeId: task.taskTypeId,
        areaId: task.areaId,
        difficulty: task.difficulty,
        weightPercentage: task.weightPercentage,
        estimatedMinutes: task.estimatedMinutes,
        actualMinutes,
      });
    }
    // Forgotten running sessions inflate the actual duration and teach the
    // model that everything takes hours: excluded from training, but counted.
    const keep = new Set(
      keepIndicesWithoutUpperOutliers(rows.map((row) => row.actualMinutes)),
    );
    const cleaned = rows.filter((_, index) => keep.has(index));
    return { rows: cleaned, trimmedSamples: rows.length - cleaned.length };
  }

  /**
   * Historical accuracy of Rodrigo's own manual `estimatedMinutes` against
   * real time logged via StudySession - deliberately separate from
   * getOrTrainModel()/predictDuration() above: those predict a duration
   * going forward, this looks backward at how good the human guess itself
   * has been. Only tasks with both a manual estimate AND at least one
   * finished session qualify - a task with no session yet has nothing to
   * compare against.
   *
   * S-17: the session time per task is summed in Postgres
   * (loadAggregatedTaskSessions) instead of loading every nested session,
   * and only tasks with known study time are read (the others were skipped
   * below anyway). No history window here: same result as before.
   */
  async getEstimationAccuracy(userId: string): Promise<EstimationAccuracy> {
    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        estimatedMinutes: { gt: 0 },
        AND: [hasStudyTimeWhere()],
      },
      select: {
        id: true,
        estimatedMinutes: true,
        recalledStudyMinutes: true,
      },
    });
    const sessionsByTask = await loadAggregatedTaskSessions(
      this.prisma,
      userId,
      tasks.map((task) => task.id),
    );

    let sampleSize = 0;
    let sumAbsPercentError = 0;
    let sumEstimated = 0;
    let sumActual = 0;
    let accurateCount = 0;
    let overestimatedCount = 0;
    let underestimatedCount = 0;

    for (const task of tasks) {
      const estimated = task.estimatedMinutes as number; // filtered in the where above
      if (estimated <= 0) continue; // avoids division by zero below, meaningless anyway

      const actual = resolveStudyMinutes(
        sessionsByTask.get(task.id) ?? [],
        task.recalledStudyMinutes,
      );
      if (actual <= 0) continue; // without a known time there is nothing to compare against
      const percentError = (Math.abs(actual - estimated) / estimated) * 100;

      sampleSize += 1;
      sumAbsPercentError += percentError;
      sumEstimated += estimated;
      sumActual += actual;

      if (percentError <= ESTIMATION_ACCURACY_TOLERANCE_PCT) {
        accurateCount += 1;
      } else if (estimated > actual) {
        overestimatedCount += 1;
      } else {
        underestimatedCount += 1;
      }
    }

    if (sampleSize === 0) {
      return {
        sampleSize: 0,
        avgAbsPercentError: null,
        avgEstimatedMinutes: null,
        avgActualMinutes: null,
        accurateCount: 0,
        overestimatedCount: 0,
        underestimatedCount: 0,
      };
    }

    return {
      sampleSize,
      avgAbsPercentError:
        Math.round((sumAbsPercentError / sampleSize) * 10) / 10,
      avgEstimatedMinutes: Math.round(sumEstimated / sampleSize),
      avgActualMinutes: Math.round(sumActual / sampleSize),
      accurateCount,
      overestimatedCount,
      underestimatedCount,
    };
  }

  private async computeActualMinutesForTask(
    userId: string,
    taskId: string,
  ): Promise<number | null> {
    // Query always run fresh (never from the model cache):
    // a session may have just ended, and the detail view should
    // reflect that immediately.
    const sessions = await this.prisma.studySession.findMany({
      where: { userId, taskId, endedAt: { not: null } },
      select: { startedAt: true, endedAt: true, focusRating: true },
    });
    if (sessions.length === 0) return null;
    return sumSessionMinutes(sessions);
  }

  private toRange(
    predictedMinutes: number,
    interval: RatioInterval,
  ): { low: number; high: number } | null {
    if (interval.lowRatio === 1 && interval.highRatio === 1) return null;
    return {
      low: Math.max(1, Math.round(predictedMinutes * interval.lowRatio)),
      high: Math.round(predictedMinutes * interval.highRatio),
    };
  }

  private async resolveTaskTypeId(typeKey: string): Promise<string> {
    const taskType = await this.prisma.taskType.findUnique({
      where: { key: typeKey },
    });
    if (!taskType || !taskType.isActive) {
      throw new BadRequestException(
        `Task type "${typeKey}" invalid or inactive.`,
      );
    }
    return taskType.id;
  }
}
