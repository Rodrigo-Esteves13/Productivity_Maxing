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
          {/* Publicas, como o dontpad: ler e escrever sem conta. */}
          <Route path="/pad" element={<Pad />} />
          <Route path="/pad/:slug" element={<Pad />} />
          <Route path="/classes" element={<PrivateRoute><ClassGroups /></PrivateRoute>} />
          <Route path="/classes/:classGroupId" element={<PrivateRoute><ClassGroupPage /></PrivateRoute>} />
          <Route path="/classes/:classGroupId/notes/:noteId" element={<PrivateRoute><ClassGroupNote /></PrivateRoute>} />
          <Route path="/classes/:classGroupId/subjects/:linkId/:entryId" element={<PrivateRoute><ClassGroupSubjectEntry /></PrivateRoute>} />
          {/* Caminhos antigos em portugues (links de convite e avisos ja
              enviados): reencaminham para o mesmo sitio em /classes. */}
          <Route path="/turmas/*" element={<LegacyPrefixRedirect from="/turmas" to="/classes" />} />
          <Route path="/changelog" element={<PrivateRoute><Changelog /></PrivateRoute>} />
          <Route path="/my-feedback" element={<PrivateRoute><MyFeedback /></PrivateRoute>} />
          <Route path="/notes" element={<PrivateRoute><PersonalNotes /></PrivateRoute>} />
          <Route path="/finance" element={<PrivateRoute><Finance /></PrivateRoute>} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          {/* Públicas - o consent screen do Google OAuth aponta para estas */}
          <Route path="/status" element={<Status />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/eula" element={<Eula />} />
          <Route path="/dmca" element={<DmcaPolicy />} />
          {/* Também pública - quem recebe um link de "Share" numa lesson do
              Notebook não tem (nem precisa de) conta nenhuma. */}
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
          {/* Partilha so dentro da app: sem sessao, o login volta aqui. */}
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

          {/* /areas é para todos (oficiais + pessoais); só as páginas abaixo são admin. */}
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

          {/* O lixo (apenas URLs que não existem nas rotas acima vêm parar aqui).
              Antes disto era um <Navigate to="/" replace /> silencioso - um link
              morto ou um typo simplesmente saltava para a home sem feedback
              nenhum, e o Search Console não conseguia distinguir isso de um
              redirect válido. Agora mostra mesmo uma página 404 (noindex). */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>

      {/* Tem de estar aqui dentro do BrowserRouter, não no App.tsx - usa
          <Link> do react-router-dom, que precisa do contexto do Router. */}
      <CookieNotice />
      {/* Mesma razão: CommandPalette usa useNavigate(), que também precisa
          de estar dentro do Router. Gated internamente por isAuthenticated
          - não faz sentido nas páginas públicas de login/registo. */}
      <CommandPaletteHost />
      {/* Same pattern as CommandPalette above: mounted once, gated
          internally (isAuthenticated + an active session), so it stays
          visible across every navigation instead of remounting per page
          the way it would if it lived inside PageLayout instead. */}
      <GlobalStudyTimerHost />
      {/* Casos pontuais: chunk proprio, sem esqueleto enquanto chega. */}
      <Suspense fallback={null}>
        <DailyDigestHost />
      </Suspense>
      <RoutePrefetcher />
      {/* Montado uma vez: abre sozinho a pedir Confirm/Deny quando o
          horário, os turnos ou o plano mudam e o Google Calendar está
          ligado. Gated internamente por isAuthenticated. */}
      <Suspense fallback={null}>
        <CalendarSyncReviewModal />
      </Suspense>
      {/* Pede as notificacoes uma vez, logo ao entrar com sessao iniciada
          (gated por dentro). Depois a escolha vive no Profile. */}
      <PushPermissionPrompt />
      {/* Reenvia a subscricao push deste dispositivo ao abrir a app, ao
          trocar de conta ou de lingua (gated por dentro). */}
      <PushSubscriptionSync />
    </BrowserRouter>
  );
}
