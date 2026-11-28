import type { Task } from '../types/models';
import { DEFAULT_STREAK_REST_MODE, type StreakRestMode } from '../lib/streakRest';

// "Project" is not an Area, it is a TaskType like any other (e.g. "PROJETO"),
// configurable by the admin at /admin/task-types. Since the exact key is dynamic,
// it is identified here by key/label containing "proj". If your project
// TaskType has a different key (e.g. "TRABALHO_FINAL"), change this regex.
export const PROJECT_TYPE_PATTERN = /proj/i;

// Day key in LOCAL time zone (not UTC). "toISOString()" converts
// to UTC before cutting the date, which gives the wrong day whenever local
// time is near midnight and the zone is not UTC+0 (e.g. 00:30 in
// Lisbon/Porto in summer time becomes "yesterday" in UTC). This caused
// streaks to start or break by themselves near midnight.
export function toLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface ProfileStats {
  completed: number;
  active: number;
  projects: number;
  streak: number;
  // Forgiven days (rest) within the current streak; they neither add nor break.
  restDaysUsed: number;
  // No activity today, streak > 0 and today is not a forgiven day.
  streakAtRisk: boolean;
}

function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

// Monday (local key) of the Mon-Sun calendar week that contains the day.
function weekStartKey(date: Date): string {
  const sinceMonday = (date.getDay() + 6) % 7;
  return toLocalDayKey(addDays(date, -sinceMonday));
}

function isWeekend(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

interface StreakState {
  streak: number;
  forgiven: string[];
  usedWeeks: Set<string>;
  todayDone: boolean;
}

// Forward simulation: from the first day with activity to yesterday; today only
// counts if it already has activity (today still to do never breaks the streak).
function simulateStreak(doneDayKeys: Set<string>, mode: StreakRestMode, now: Date): StreakState {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDayKey(today);
  const past = [...doneDayKeys].filter((k) => k < todayKey).sort();
  const state: StreakState = {
    streak: 0,
    forgiven: [],
    usedWeeks: new Set(),
    todayDone: doneDayKeys.has(todayKey),
  };
  if (past.length > 0) {
    for (let cursor = parseDayKey(past[0]); toLocalDayKey(cursor) < todayKey; cursor = addDays(cursor, 1)) {
      const key = toLocalDayKey(cursor);
      if (doneDayKeys.has(key)) {
        state.streak += 1;
      } else if (mode === 'weekends' && isWeekend(cursor)) {
        state.forgiven.push(key);
      } else if (mode === 'weeklyFreeze' && !state.usedWeeks.has(weekStartKey(cursor))) {
        state.usedWeeks.add(weekStartKey(cursor));
        state.forgiven.push(key);
      } else {
        state.streak = 0;
        state.forgiven = [];
      }
    }
  }
  if (state.todayDone) state.streak += 1;
  return state;
}

export interface StreakResult {
  streak: number;
  restDaysUsed: number;
  atRisk: boolean;
}

export function computeStreak(
  doneDayKeys: Set<string>,
  mode: StreakRestMode = DEFAULT_STREAK_REST_MODE,
  now: Date = new Date()
): StreakResult {
  const state = simulateStreak(doneDayKeys, mode, now);
  // Forgiven ones at the end (with no activity after) do not belong to the shown streak.
  const lastDone = [...doneDayKeys].filter((k) => k <= toLocalDayKey(now)).sort().pop();
  const restDaysUsed = state.forgiven.filter((k) => lastDone !== undefined && k < lastDone).length;
  return { streak: state.streak, restDaysUsed, atRisk: isAtRisk(state, mode, now) };
}

function isAtRisk(state: StreakState, mode: StreakRestMode, now: Date): boolean {
  if (state.todayDone || state.streak <= 0) return false;
  if (mode === 'weekends' && isWeekend(now)) return false;
  if (mode === 'weeklyFreeze' && !state.usedWeeks.has(weekStartKey(now))) return false;
  return true;
}

export function streakAtRisk(
  doneDayKeys: Set<string>,
  mode: StreakRestMode = DEFAULT_STREAK_REST_MODE,
  now: Date = new Date()
): boolean {
  return isAtRisk(simulateStreak(doneDayKeys, mode, now), mode, now);
}

export function computeProfileStats(
  tasks: Task[],
  projectTypeKeys: Set<string>,
  mode: StreakRestMode = DEFAULT_STREAK_REST_MODE,
  now: Date = new Date()
): ProfileStats {
  const completedTasks = tasks.filter((t) => t.progressStatus === 'COMPLETED');
  const completed = completedTasks.length;
  const active = tasks.length - completed;
  const projects = tasks.filter((t) => projectTypeKeys.has(t.type)).length;

  // The backend stores "completedAt" (actual completion moment); old tasks
  // without it use "date" as fallback so the streak does not disappear.
  const doneDayKeys = new Set(
    completedTasks.map((t) => toLocalDayKey(new Date(t.completedAt ?? t.date)))
  );
  const { streak, restDaysUsed, atRisk } = computeStreak(doneDayKeys, mode, now);
  return { completed, active, projects, streak, restDaysUsed, streakAtRisk: atRisk };
}

export function extractProjectTypeKeys(taskTypes: { key: string; label: string }[]): Set<string> {
  return new Set(
    taskTypes
      .filter((t) => PROJECT_TYPE_PATTERN.test(t.key) || PROJECT_TYPE_PATTERN.test(t.label))
      .map((t) => t.key)
  );
}
