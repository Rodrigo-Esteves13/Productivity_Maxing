import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  addUtcDays,
  diffUtcDays,
  getLisbonNow,
  lisbonDayBounds,
  parseDateKey,
  toDateKey,
  toLisbonDateKey,
} from '../common/date-key.util';
import { MS_PER_MINUTE } from '../common/time.constants';
import { pearson, type CorrelationResult } from './correlation.util';
import { detectBurnout, type BurnoutResult } from './burnout.util';
import {
  BURNOUT_BASELINE_DAYS,
  BURNOUT_RECENT_DAYS,
  INSIGHTS_WINDOW_DAYS,
} from './wellbeing.constants';

interface DayStudy {
  minutes: number;
  focusSum: number;
  focusCount: number;
}

export interface WellbeingInsights {
  windowDays: number;
  loggedDays: number;
  averageMood: number | null;
  // Mood of the day vs average focus of that day's sessions.
  moodVsFocus: CorrelationResult;
  // Mood of the day vs minutes studied that day.
  moodVsStudyMinutes: CorrelationResult;
  // Energy of the day vs average focus (only days with energy recorded).
  energyVsFocus: CorrelationResult;
  // Stress of the day vs average focus (only days with stress recorded).
  stressVsFocus: CorrelationResult;
  // Mood/energy falling with load maintained or stress rising.
  burnout: BurnoutResult;
}

// Crosses the daily mood record with the study sessions of the last
// INSIGHTS_WINDOW_DAYS days. Focus vs grades already exists (FocusEffectService).
@Injectable()
export class WellbeingInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string): Promise<WellbeingInsights> {
    const { today } = getLisbonNow();
    const fromDate = addUtcDays(today, -(INSIGHTS_WINDOW_DAYS - 1));
    const { start } = lisbonDayBounds(toDateKey(fromDate));
    const { end } = lisbonDayBounds(toDateKey(today));

    const [logs, sessions] = await Promise.all([
      this.prisma.moodLog.findMany({
        where: { userId, date: { gte: fromDate, lte: today } },
        select: { date: true, mood: true, energy: true, stress: true },
      }),
      this.prisma.studySession.findMany({
        where: {
          userId,
          startedAt: { gte: start, lt: end },
          endedAt: { not: null },
        },
        select: { startedAt: true, endedAt: true, focusRating: true },
      }),
    ]);

    const studyByDay = new Map<string, DayStudy>();
    for (const s of sessions) {
      if (!s.endedAt) continue;
      const key = toLisbonDateKey(s.startedAt);
      const day = studyByDay.get(key) ?? {
        minutes: 0,
        focusSum: 0,
        focusCount: 0,
      };
      day.minutes += Math.max(
        0,
        (s.endedAt.getTime() - s.startedAt.getTime()) / MS_PER_MINUTE,
      );
      if (s.focusRating !== null) {
        day.focusSum += s.focusRating;
        day.focusCount += 1;
      }
      studyByDay.set(key, day);
    }

    const avgFocus = (key: string): number | null => {
      const day = studyByDay.get(key);
      return day && day.focusCount > 0 ? day.focusSum / day.focusCount : null;
    };
    const focusPairs = (pick: (log: (typeof logs)[number]) => number | null) =>
      logs.flatMap((log): [number, number][] => {
        const x = pick(log);
        const y = avgFocus(toDateKey(log.date));
        return x !== null && y !== null ? [[x, y]] : [];
      });

    // Study minutes of the last week and of the 3 before (by Lisbon day).
    let studyRecent = 0;
    let studyBaseline = 0;
    for (const [key, day] of studyByDay) {
      const daysAgo = diffUtcDays(parseDateKey(key), today);
      if (daysAgo < BURNOUT_RECENT_DAYS) studyRecent += day.minutes;
      else if (daysAgo < BURNOUT_RECENT_DAYS + BURNOUT_BASELINE_DAYS)
        studyBaseline += day.minutes;
    }
    const burnout = detectBurnout(
      logs.map((l) => ({
        daysAgo: diffUtcDays(l.date, today),
        mood: l.mood,
        energy: l.energy,
        stress: l.stress,
      })),
      studyRecent,
      studyBaseline,
    );

    const averageMood =
      logs.length > 0
        ? Math.round(
            (logs.reduce((sum, l) => sum + l.mood, 0) / logs.length) * 10,
          ) / 10
        : null;

    return {
      windowDays: INSIGHTS_WINDOW_DAYS,
      loggedDays: logs.length,
      averageMood,
      moodVsFocus: pearson(focusPairs((l) => l.mood)),
      // Day without sessions = 0 minutes: it also counts (low mood, did not study).
      moodVsStudyMinutes: pearson(
        logs.map((l): [number, number] => [
          l.mood,
          studyByDay.get(toDateKey(l.date))?.minutes ?? 0,
        ]),
      ),
      energyVsFocus: pearson(focusPairs((l) => l.energy)),
      stressVsFocus: pearson(focusPairs((l) => l.stress)),
      burnout,
    };
  }
}
