import { Suspense } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import LegacyPrefixRedirect from './LegacyPrefixRedirect';
import PrivateRoute from './PrivateRoute';
import AdminRoute from './AdminRoute';
import RootRedirect from './RootRedirect';
import Login from '../pages/Login';
import AuthCallback from '../components/Auth/AuthCallback';
import CookieNotice from '../components/Legal/CookieNotice';
import CommandPaletteHost from '../components/CommandPalette/CommandPaletteHost';
import GlobalStudyTimerHost from '../components/Study/GlobalStudyTimerHost';
import RoutePrefetcher from './RoutePrefetcher';
import PushPermissionPrompt from '../pwa/PushPermissionPrompt';
import PushSubscriptionSync from '../pwa/PushSubscriptionSync';
import RouteSkeleton from '../components/UI/RouteSkeleton';
import {
  Register,
  ForgotPassword,
  DailyDigestHost,
  CalendarSyncReviewModal,
  Dashboard,
  Tasks,
  Focus,
  Schedule,
  Notebook,
  Profile,
  Developer,
  Devices,
  Agent,
  Areas,
  Flashcards,
  Quizzes,
  QuizDetail,
  SharedQuiz,
  Social,
  FriendNotes,
  FriendProfile,
  FriendLink,
  FriendNoteEntry,
  TaskPacks,
  ImportTaskPack,
  Users,
  Security,
  Appeals,
  FeedbackAdmin,
  MyFeedback,
  PersonalNotes,
  Finance,
  FriendCodeRequestsAdmin,
  AdminUserProfile,
  TaskTypes,
  PrivacyPolicy,
  SharedNotebookEntry,
  TermsOfService,
  Eula,
  DmcaPolicy,
  WeeklyReview,
  Wellbeing,
  ReportCard,
  PeriodReview,
  Ratings,
  CourseRisk,
  Pad,
  PadsAdmin,
  ClassGroups,
  ClassGroupPage,
  ClassGroupNote,
  ClassGroupSubjectEntry,
  Changelog,
  Status,
  NotFound,
  ResetPassword,
  VerifyEmail,
  SetPassword,
  LoginTwoFactor,
  preloadInitialRoute,
} from './pages';

preloadInitialRoute(window.location.pathname);

// Route-level code splitting: everything below only downloads its JS chunk
// when the user actually navigates there, instead of all of it (including
// recharts/xlsx-heavy pages like Dashboard, and admin-only pages almost
// nobody hits) being bundled into the one script every visitor's browser
// has to parse before anything renders. Login/AuthCallback stay eager
// on purpose - they're the actual entry point for a first-time or logged-out
// visitor, and lazy-loading them would just add a network round-trip to the
// page almost everyone hits first. Register/ForgotPassword are lazy (F-45). ResetPassword, VerifyEmail and the 2FA step are lazy:
// they're only opened from an email link or a 2FA account, and ResetPassword
// pulls in the whole Supabase client (~200 KB) that nothing else uses.
// Home is lazy too, but imported inside RootRedirect.tsx itself (see
// there) rather than here, since an authenticated user hitting "/" never
// needs it at all.
// As paginas (lazy, com preload) vivem em ./pages: os links do menu
// usam o mesmo modulo para as pre-carregar antes do clique.
export default function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteSkeleton />}>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/set-password" element={<SetPassword />} />
          <Route path="/login/2fa" element={<LoginTwoFactor />} />
          <Route path="/review" element={<PrivateRoute><WeeklyReview /></PrivateRoute>} />
          <Route path="/wellbeing" element={<PrivateRoute><Wellbeing /></PrivateRoute>} />
          <Route path="/ratings" element={<PrivateRoute><Ratings /></PrivateRoute>} />
          <Route path="/risk" element={<PrivateRoute><CourseRisk /></PrivateRoute>} />
          <Route path="/report-card" element={<PrivateRoute><ReportCard /></PrivateRoute>} />
          <Route path="/period-review" element={<PrivateRoute><PeriodReview /></PrivateRoute>} />
          {/* Public, like dontpad: read and write without an account. */}
          <Route path="/pad" element={<Pad />} />
          <Route path="/pad/:slug" element={<Pad />} />
          <Route path="/classes" element={<PrivateRoute><ClassGroups /></PrivateRoute>} />
          <Route path="/classes/:classGroupId" element={<PrivateRoute><ClassGroupPage /></PrivateRoute>} />
          <Route path="/classes/:classGroupId/notes/:noteId" element={<PrivateRoute><ClassGroupNote /></PrivateRoute>} />
          <Route path="/classes/:classGroupId/subjects/:linkId/:entryId" element={<PrivateRoute><ClassGroupSubjectEntry /></PrivateRoute>} />
          {/* Old Portuguese paths (invite links and notifications already
              sent): forward to the same place under /classes. */}
          <Route path="/turmas/*" element={<LegacyPrefixRedirect from="/turmas" to="/classes" />} />
          <Route path="/changelog" element={<PrivateRoute><Changelog /></PrivateRoute>} />
          <Route path="/my-feedback" element={<PrivateRoute><MyFeedback /></PrivateRoute>} />
          <Route path="/notes" element={<PrivateRoute><PersonalNotes /></PrivateRoute>} />
          <Route path="/finance" element={<PrivateRoute><Finance /></PrivateRoute>} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          {/* Public: the Google OAuth consent screen points to these */}
          <Route path="/status" element={<Status />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/eula" element={<Eula />} />
          <Route path="/dmca" element={<DmcaPolicy />} />
          {/* Also public: whoever receives a "Share" link on a Notebook
              lesson does not have (nor need) any account. */}
          <Route path="/shared/:token" element={<SharedNotebookEntry />} />

          {/* ROTAS PRIVADAS */}
          <Route
            path="/dashboard"
            element={<PrivateRoute><Dashboard /></PrivateRoute>}
          />
          <Route
            path="/tasks"
            element={<PrivateRoute><Tasks /></PrivateRoute>}
          />
          <Route
            path="/focus"
            element={<PrivateRoute><Focus /></PrivateRoute>}
          />
          <Route
            path="/schedule"
            element={<PrivateRoute><Schedule /></PrivateRoute>}
          />
          <Route
            path="/notebook"
            element={<PrivateRoute><Notebook /></PrivateRoute>}
          />
          <Route
            path="/areas"
            element={<PrivateRoute><Areas /></PrivateRoute>}
          />
          <Route
            path="/flashcards"
            element={<PrivateRoute><Flashcards /></PrivateRoute>}
          />
          <Route
            path="/quizzes"
            element={<PrivateRoute><Quizzes /></PrivateRoute>}
          />
          {/* Sharing only inside the app: without a session, login comes back here. */}
          <Route
            path="/quizzes/shared/:token"
            element={<PrivateRoute><SharedQuiz /></PrivateRoute>}
          />
          <Route
            path="/quizzes/:quizId"
            element={<PrivateRoute><QuizDetail /></PrivateRoute>}
          />
          <Route
            path="/social/add/:code"
            element={<PrivateRoute><FriendLink /></PrivateRoute>}
          />
          <Route
            path="/social/friends/:userId"
            element={<PrivateRoute><FriendProfile /></PrivateRoute>}
          />
          <Route
            path="/social/notes/:ownerId"
            element={<PrivateRoute><FriendNotes /></PrivateRoute>}
          />
          <Route
            path="/social/notes/:ownerId/:entryId"
            element={<PrivateRoute><FriendNoteEntry /></PrivateRoute>}
          />
          <Route
            path="/social"
            element={<PrivateRoute><Social /></PrivateRoute>}
          />
          <Route
            path="/task-packs"
            element={<PrivateRoute><TaskPacks /></PrivateRoute>}
          />
          <Route
            path="/packs/:code"
            element={<PrivateRoute><ImportTaskPack /></PrivateRoute>}
          />
          <Route path="/shared-with-me" element={<Navigate to="/social" replace />} />
          <Route
            path="/profile"
            element={<PrivateRoute><Profile /></PrivateRoute>}
          />
          <Route
            path="/developer"
            element={<PrivateRoute><Developer /></PrivateRoute>}
          />
          <Route
            path="/devices"
            element={<PrivateRoute><Devices /></PrivateRoute>}
          />
          <Route
            path="/agent"
            element={<PrivateRoute><Agent /></PrivateRoute>}
          />

          {/* /areas is for everyone (official + personal); only the pages below are admin. */}
          <Route element={<AdminRoute />}>
            <Route path="/users" element={<Users />} />
            <Route path="/users/:userId" element={<AdminUserProfile />} />
            <Route path="/security" element={<Security />} />
            <Route path="/appeals" element={<Appeals />} />
            <Route path="/feedback" element={<FeedbackAdmin />} />
            <Route path="/friend-code-requests" element={<FriendCodeRequestsAdmin />} />
            <Route path="/task-types" element={<TaskTypes />} />
            <Route path="/pads-admin" element={<PadsAdmin />} />
          </Route>

          {/* The catch-all (only URLs that do not exist in the routes above end up here).
              Before this it was a silent <Navigate to="/" replace />: a dead
              link or a typo simply jumped to home with no feedback
              at all, and Search Console could not tell that apart from a
              valid redirect. Now it does show a 404 page (noindex). */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>

      {/* Must be here inside BrowserRouter, not in App.tsx: it uses
          <Link> from react-router-dom, which needs the Router context. */}
      <CookieNotice />
      {/* Same reason: CommandPalette uses useNavigate(), which also needs
          to be inside the Router. Gated internally by isAuthenticated:
          it makes no sense on the public login/register pages. */}
      <CommandPaletteHost />
      {/* Same pattern as CommandPalette above: mounted once, gated
          internally (isAuthenticated + an active session), so it stays
          visible across every navigation instead of remounting per page
          the way it would if it lived inside PageLayout instead. */}
      <GlobalStudyTimerHost />
      {/* Occasional cases: own chunk, no skeleton while it arrives. */}
      <Suspense fallback={null}>
        <DailyDigestHost />
      </Suspense>
      <RoutePrefetcher />
      {/* Mounted once: opens by itself asking Confirm/Deny when the
          timetable, shifts or plan change and Google Calendar is
          connected. Gated internally by isAuthenticated. */}
      <Suspense fallback={null}>
        <CalendarSyncReviewModal />
      </Suspense>
      {/* Asks for notifications once, right on entering signed in
          (gated inside). After that the choice lives in the Profile. */}
      <PushPermissionPrompt />
      {/* Resends the push subscription of this device on opening the app, on
          switching account or language (gated inside). */}
      <PushSubscriptionSync />
    </BrowserRouter>
  );
}
