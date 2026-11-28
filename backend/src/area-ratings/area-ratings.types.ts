// Shared contract of N48 (personal rating of teacher and course and
// statistics). Fixed shapes: backend and frontend depend on them.
//
// Routes (JWT, everything filtered by userId):
//   GET    /area-ratings                 -> AreaRating[]
//   GET    /area-ratings/stats?periodId= -> RatingStats  (literal, before :areaId)
//   PUT    /area-ratings/:areaId         body { teacherRating?, courseLiking? } (1-5 or null)
//   DELETE /area-ratings/:areaId         -> 204

export interface AreaRating {
  areaId: string;
  /** 1-5, null = no rating. */
  teacherRating: number | null;
  courseLiking: number | null;
}

export interface RatingCourseRow {
  areaId: string;
  areaName: string;
  colorHex: string;
  teacherName: string | null;
  teacherRating: number | null;
  courseLiking: number | null;
  /** Average focoRating (1-5) of the course sessions, null without rated sessions. */
  avgFocus: number | null;
  studiedMinutes: number;
  /** Average final grade of the course normalized 0-1, null without grades. */
  gradeFraction: number | null;
}

/** Like = rating >= 4, dislike = <= 2 (3 is neutral and is left out). */
export interface RatingQuadrants {
  likedGradeHigh: number;
  likedGradeLow: number;
  notLikedGradeHigh: number;
  notLikedGradeLow: number;
}

export interface RatingCorrelation {
  /** Spearman coefficient in [-1, 1], null if there is no data. */
  r: number | null;
  n: number;
  /** n >= minSample. If false the UI says "insufficient data". */
  enough: boolean;
  /**
   * Why there is no usable coefficient. 'insufficient' = enough false;
   * 'no_variation' = enough true but one side has all values equal (r null);
   * null = usable r.
   */
  reason?: CorrelationReason | null;
}

export type CorrelationReason = 'insufficient' | 'no_variation';

export interface TeacherRatingSummary {
  teacherName: string;
  courses: number;
  avgRating: number | null;
  avgGradeFraction: number | null;
}

export interface RatingStats {
  /** Minimum sample to show correlations (backend constant). */
  minSample: number;
  courses: RatingCourseRow[];
  /** "High grade" = above the average of the user's own courses. */
  quadrants: { teacher: RatingQuadrants; course: RatingQuadrants };
  correlations: {
    teacherVsGrade: RatingCorrelation;
    courseVsGrade: RatingCorrelation;
    focusVsGrade: RatingCorrelation;
    courseVsFocus: RatingCorrelation;
  };
  byTeacher: TeacherRatingSummary[];
}
