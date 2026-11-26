import { Module } from "@nestjs/common";
import { CreationsModule } from "../creations/creations.module";
import { ConversationController } from "./conversation.controller";
import { ConversationService } from "./conversation.service";

@Module({
  imports: [CreationsModule],
  controllers: [ConversationController],
  providers: [ConversationService],
})
export class ConversationModule {}
