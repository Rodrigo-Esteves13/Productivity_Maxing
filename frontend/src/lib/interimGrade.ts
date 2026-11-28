// Same rule as the backend (roundInterimGrade in grade-average.util.ts): with the
// program option roundInterimGrades, each real grade entered counts
// rounded to the integer (15.5 counts as 16). Without the option, unchanged.
export function roundInterimGrade(grade: number, roundInterimGrades: boolean): number {
  return roundInterimGrades ? Math.round(grade) : grade;
}
