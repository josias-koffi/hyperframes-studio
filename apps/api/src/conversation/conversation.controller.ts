import { Controller, Get, Inject, Param, ParseUUIDPipe } from "@nestjs/common";
import { ConversationService } from "./conversation.service";

@Controller("creations")
export class ConversationController {
  constructor(@Inject(ConversationService) private readonly conversation: ConversationService) {}

  /** Le fil de la création : la demande, les étapes en cartes A2UI, les retours. */
  @Get(":id/conversation")
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.conversation.get(id);
  }
}
