import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
// Alias: the app already has a ScheduleModule (class timetable).
import { ScheduleModule as CronScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UsersModule } from './users/users.module';
import { TasksModule } from './tasks/tasks.module';
import { TaskTypesModule } from './task-types/task-types.module';
import { PrioritiesModule } from './priorities/priorities.module';
import { PrismaModule } from './prisma/prisma.module';
import { AreasModule } from './areas/areas.module';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { SecurityLogsModule } from './security-logs/security-logs.module';
import { StudySessionsModule } from './study-sessions/study-sessions.module';
import { CalendarModule } from './calendar/calendar.module';
import { AgentModule } from './agent/agent.module';
import { AcademicProgramsModule } from './academic-programs/academic-programs.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { PredictionModule } from './prediction/prediction.module';
import { ScheduleModule } from './schedule/schedule.module';
import { RemindersModule } from './reminders/reminders.module';
import { StudyPlanModule } from './study-plan/study-plan.module';
import { WorkShiftsModule } from './work-shifts/work-shifts.module';
import { NotebookModule } from './notebook/notebook.module';
import { PushModule } from './push/push.module';
import { FeedbackModule } from './feedback/feedback.module';
import { TaskPacksModule } from './task-packs/task-packs.module';
import { SocialModule } from './social/social.module';
import { GradeComponentsModule } from './grade-components/grade-components.module';
import { ApprovalRulesModule } from './approval-rules/approval-rules.module';
import { AreaInterestsModule } from './area-interests/area-interests.module';
import { AreaTeachersModule } from './area-teachers/area-teachers.module';
import { FlashcardsModule } from './flashcards/flashcards.module';
import { QuizzesModule } from './quizzes/quizzes.module';
import { AreaRatingsModule } from './area-ratings/area-ratings.module';
import { CourseRiskModule } from './course-risk/course-risk.module';
import { BannedIpsModule } from './banned-ips/banned-ips.module';
import { AppealsModule } from './appeals/appeals.module';
import { WellbeingModule } from './wellbeing/wellbeing.module';
import { PersonalNotesModule } from './personal-notes/personal-notes.module';
import { FinanceModule } from './finance/finance.module';
import { PadsModule } from './pads/pads.module';
import { ClassGroupsModule } from './class-groups/class-groups.module';
import { TaskTemplatesModule } from './task-templates/task-templates.module';
import { BannedIpGuard } from './common/guards/banned-ip.guard';
import { CsrfGuard } from './auth/guards/csrf.guard';
import { LoggingThrottlerGuard } from './common/guards/logging-throttler.guard';
import {
  DEFAULT_REQUESTS_PER_MINUTE,
  THROTTLE_WINDOW_MS,
} from './common/throttle.util';
import { MaintenanceGuard } from './common/guards/maintenance.guard';
import { RequestUserLoggerInterceptor } from './common/interceptors/request-user-logger.interceptor';

@Module({
  imports: [
    // 100 requests per minute
    // Single instance assumption (S-34): the throttler keeps the counters
    // in memory, per process. With several instances the effective limit becomes
    // N times higher. If scaling: use Redis storage in the throttler
    // (ThrottlerStorageRedisService) so the counters are shared.
    ThrottlerModule.forRoot([
      {
        ttl: THROTTLE_WINDOW_MS,
        limit: DEFAULT_REQUESTS_PER_MINUTE,
      },
    ]),
    // @Cron jobs inside the app (hourly Finance prices).
    CronScheduleModule.forRoot(),
    UsersModule,
    TasksModule,
    TaskTypesModule,
    PrioritiesModule,
    PrismaModule,
    AreasModule,
    AuthModule,
    HealthModule,
    SecurityLogsModule,
    StudySessionsModule,
    CalendarModule,
    AgentModule,
    AcademicProgramsModule,
    TelemetryModule,
    PredictionModule,
    ScheduleModule,
    RemindersModule,
    StudyPlanModule,
    WorkShiftsModule,
    NotebookModule,
    PushModule,
    FeedbackModule,
    TaskPacksModule,
    SocialModule,
    GradeComponentsModule,
    ApprovalRulesModule,
    AreaInterestsModule,
    AreaTeachersModule,
    FlashcardsModule,
    QuizzesModule,
    AreaRatingsModule,
    CourseRiskModule,
    BannedIpsModule,
    AppealsModule,
    WellbeingModule,
    PadsModule,
    ClassGroupsModule,
    PersonalNotesModule,
    FinanceModule,
    TaskTemplatesModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // First of all: a banned IP should not even learn that the app is
    // in maintenance, or receive a 429 from the throttler, only a bare 403, as
    // early as possible in the pipeline. See common/guards/banned-ip.guard.ts.
    {
      provide: APP_GUARD,
      useClass: BannedIpGuard,
    },
    // Runs first (registration order = execution order for APP_GUARD):
    // when MAINTENANCE_MODE is on, every request short-circuits here with
    // a 503 before it can even hit the throttler or CSRF check below - no
    // reason to count a maintenance-window request against anyone's rate
    // limit, or to require a CSRF token nobody can obtain from a page
    // that never rendered.
    {
      provide: APP_GUARD,
      useClass: MaintenanceGuard,
    },
    // The global Guard goes in here to protect all routes automatically.
    // LoggingThrottlerGuard is a normal ThrottlerGuard (same limits,
    // same behavior) that only adds: writes a SecurityLog whenever
    // it blocks a request, see common/guards/logging-throttler.guard.ts
    // and the /admin/security-logs page in the frontend.
    {
      provide: APP_GUARD,
      useClass: LoggingThrottlerGuard,
    },
    // Second global Guard: validates CSRF (double-submit cookie) on all
    // requests that change state and use a cookie session.
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    // Global interceptor: writes to the terminal, for each request, which
    // authenticated user made it (or "anonymous"). Runs after the Guards,
    // so it already sees req.user filled in by JwtStrategy on protected
    // routes.
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestUserLoggerInterceptor,
    },
  ],
})
export class AppModule {}
