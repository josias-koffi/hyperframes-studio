import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { SetupController } from "./setup.controller";
import { SetupService } from "./setup.service";

@Module({
  imports: [AiModule],
  controllers: [SetupController],
  providers: [SetupService],
})
export class SetupModule {}
