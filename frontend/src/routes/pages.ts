import { lazyWithPreload } from '../lib/lazyWithPreload';

// All lazy pages of the app, in one place. lazyWithPreload lets the
// links (PrefetchLink) and the RoutePrefetcher download the chunk before the
// click, so changing page does not go through the loading skeleton.

export const Register = lazyWithPreload(() => import('../pages/Register'));
export const ForgotPassword = lazyWithPreload(() => import('../pages/ForgotPassword'));
// Occasional cases (daily digest, Google Calendar review): outside the entry chunk.
export const DailyDigestHost = lazyWithPreload(() => import('../components/Digest/DailyDigestHost'));
export const CalendarSyncReviewModal = lazyWithPreload(() => import('../components/Schedule/CalendarSyncReviewModal'));
export const Dashboard = lazyWithPreload(() => import('../pages/Dashboard'));
export const Tasks = lazyWithPreload(() => import('../pages/Tasks'));
export const Focus = lazyWithPreload(() => import('../pages/Focus'));
export const Schedule = lazyWithPreload(() => import('../pages/Schedule'));
export const Notebook = lazyWithPreload(() => import('../pages/Notebook'));
export const Profile = lazyWithPreload(() => import('../pages/Profile'));
export const Developer = lazyWithPreload(() => import('../pages/Developer'));
export const Devices = lazyWithPreload(() => import('../pages/Devices'));
export const Agent = lazyWithPreload(() => import('../pages/Agent'));
export const Areas = lazyWithPreload(() => import('../pages/Areas'));
export const Flashcards = lazyWithPreload(() => import('../pages/Flashcards'));
export const Quizzes = lazyWithPreload(() => import('../pages/Quizzes'));
export const QuizDetail = lazyWithPreload(() => import('../pages/QuizDetail'));
export const SharedQuiz = lazyWithPreload(() => import('../pages/SharedQuiz'));
export const Social = lazyWithPreload(() => import('../pages/Social'));
export const FriendNotes = lazyWithPreload(() => import('../pages/FriendNotes'));
export const FriendProfile = lazyWithPreload(() => import('../pages/FriendProfile'));
export const FriendLink = lazyWithPreload(() => import('../pages/FriendLink'));
export const FriendNoteEntry = lazyWithPreload(() => import('../pages/FriendNoteEntry'));
export const TaskPacks = lazyWithPreload(() => import('../pages/TaskPacks'));
export const ImportTaskPack = lazyWithPreload(() => import('../pages/ImportTaskPack'));
export const Users = lazyWithPreload(() => import('../pages/Users'));
export const Security = lazyWithPreload(() => import('../pages/Security'));
export const Appeals = lazyWithPreload(() => import('../pages/Appeals'));
export const FeedbackAdmin = lazyWithPreload(() => import('../pages/FeedbackAdmin'));
export const MyFeedback = lazyWithPreload(() => import('../pages/MyFeedback'));
export const PersonalNotes = lazyWithPreload(() => import('../pages/PersonalNotes'));
export const Finance = lazyWithPreload(() => import('../pages/Finance'));
export const FriendCodeRequestsAdmin = lazyWithPreload(() => import('../pages/FriendCodeRequestsAdmin'));
export const AdminUserProfile = lazyWithPreload(() => import('../pages/AdminUserProfile'));
export const TaskTypes = lazyWithPreload(() => import('../pages/TaskTypes'));
export const PrivacyPolicy = lazyWithPreload(() => import('../pages/PrivacyPolicy'));
export const SharedNotebookEntry = lazyWithPreload(() => import('../pages/SharedNotebookEntry'));
export const TermsOfService = lazyWithPreload(() => import('../pages/TermsOfService'));
export const Eula = lazyWithPreload(() => import('../pages/Eula'));
export const DmcaPolicy = lazyWithPreload(() => import('../pages/DmcaPolicy'));
export const WeeklyReview = lazyWithPreload(() => import('../pages/WeeklyReview'));
export const Wellbeing = lazyWithPreload(() => import('../pages/Wellbeing'));
export const ReportCard = lazyWithPreload(() => import('../pages/ReportCard'));
export const PeriodReview = lazyWithPreload(() => import('../pages/PeriodReview'));
export const Ratings = lazyWithPreload(() => import('../pages/Ratings'));
export const CourseRisk = lazyWithPreload(() => import('../pages/CourseRisk'));
export const Pad = lazyWithPreload(() => import('../pages/Pad'));
export const PadsAdmin = lazyWithPreload(() => import('../pages/PadsAdmin'));
export const ClassGroups = lazyWithPreload(() => import('../pages/ClassGroups'));
export const ClassGroupPage = lazyWithPreload(() => import('../pages/ClassGroupPage'));
export const ClassGroupNote = lazyWithPreload(() => import('../pages/ClassGroupNote'));
export const ClassGroupSubjectEntry = lazyWithPreload(() => import('../pages/ClassGroupSubjectEntry'));
export const Status = lazyWithPreload(() => import('../pages/Status'));
export const Changelog = lazyWithPreload(() => import('../pages/Changelog'));
export const NotFound = lazyWithPreload(() => import('../pages/NotFound'));
export const ResetPassword = lazyWithPreload(() => import('../pages/ResetPassword'));
export const VerifyEmail = lazyWithPreload(() => import('../pages/VerifyEmail'));
export const SetPassword = lazyWithPreload(() => import('../pages/SetPassword'));
export const LoginTwoFactor = lazyWithPreload(() => import('../pages/LoginTwoFactor'));

// First path segment -> page, to preload from a link.
const BY_SECTION: Record<string, { preload: () => Promise<unknown> }> = {
  dashboard: Dashboard,
  tasks: Tasks,
  focus: Focus,
  schedule: Schedule,
  notebook: Notebook,
  areas: Areas,
  social: Social,
  profile: Profile,
  review: WeeklyReview,
  wellbeing: Wellbeing,
  'report-card': ReportCard,
  'period-review': PeriodReview,
  ratings: Ratings,
  risk: CourseRisk,
  pad: Pad,
  classGroups: ClassGroups,
  changelog: Changelog,
  status: Status,
  agent: Agent,
  developer: Developer,
  devices: Devices,
  'task-packs': TaskPacks,
  privacy: PrivacyPolicy,
  terms: TermsOfService,
  eula: Eula,
  dmca: DmcaPolicy,
  users: Users,
  'task-types': TaskTypes,
  security: Security,
  appeals: Appeals,
  feedback: FeedbackAdmin,
  'my-feedback': MyFeedback,
  notes: PersonalNotes,
  finance: Finance,
  'friend-code-requests': FriendCodeRequestsAdmin,
};

export function preloadRoute(path: string): void {
  const section = path.split(/[?#]/)[0].split('/')[1] ?? '';
  // Failing here does not matter: the click requests the chunk again.
  BY_SECTION[section]?.preload().catch(() => undefined);
}

// Opening the app on a direct link (/dashboard, /tasks...): requests the page chunk
// (and the rest of the dictionary, through lazyWithPreload) already at startup, in parallel
// with the dictionary core and the session check, instead of only after
// both. Only single-segment paths: at /social/friends/x the page is another one.
export function preloadInitialRoute(pathname: string): void {
  if (pathname.split('/').filter(Boolean).length === 1) preloadRoute(pathname);
}

// The most used pages: preloaded in idle time right after signing in.
export const PRIMARY_PAGES = [Dashboard, Tasks, Focus, Schedule];
