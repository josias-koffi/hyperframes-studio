import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { CreationsModule } from "../creations/creations.module";
import { QueuesModule } from "../queues/queues.module";
import { CharterService } from "./charter.service";
import { ProjectsController } from "./projects.controller";
import { ProjectsService } from "./projects.service";

@Module({
  imports: [CreationsModule, AiModule, QueuesModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, CharterService],
})
export class ProjectsModule {}
