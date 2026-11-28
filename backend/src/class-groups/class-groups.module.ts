import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { PushModule } from '../push/push.module';
import { NotebookModule } from '../notebook/notebook.module';
import { TasksModule } from '../tasks/tasks.module';
import { ClassGroupsController } from './class-groups.controller';
import { ClassGroupsService } from './class-groups.service';
import { ClassGroupAccessService } from './class-group-access.service';
import { ClassGroupNotesService } from './class-group-notes.service';
import { ClassGroupFilesService } from './class-group-files.service';
import { ClassGroupAnnouncementsService } from './class-group-announcements.service';
import { ClassGroupLinkedAreasService } from './class-group-linked-areas.service';
import { ClassGroupScheduleService } from './class-group-schedule.service';
import { ClassGroupProgramsService } from './class-group-programs.service';
import { ClassGroupPacksService } from './class-group-packs.service';
import { ClassGroupInvitesService } from './class-group-invites.service';
import { ClassGroupDeadlinesService } from './class-group-deadlines.service';

@Module({
  imports: [PrismaModule, AuthModule, PushModule, NotebookModule, TasksModule],
  controllers: [ClassGroupsController],
  providers: [
    ClassGroupsService,
    ClassGroupAccessService,
    ClassGroupNotesService,
    ClassGroupFilesService,
    ClassGroupAnnouncementsService,
    ClassGroupLinkedAreasService,
    ClassGroupScheduleService,
    ClassGroupProgramsService,
    ClassGroupPacksService,
    ClassGroupInvitesService,
    ClassGroupDeadlinesService,
  ],
})
export class ClassGroupsModule {}
