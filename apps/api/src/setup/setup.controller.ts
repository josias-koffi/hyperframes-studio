import { Controller, Get, Inject, Post, UseGuards } from "@nestjs/common";
import { AdminGuard } from "../auth/admin.guard";
import { SetupService } from "./setup.service";

@Controller("setup")
export class SetupController {
  constructor(@Inject(SetupService) private readonly setup: SetupService) {}

  @Get()
  status() {
    return this.setup.status();
  }

  /** Le catalogue et les modèles par défaut sont ceux de tout le poste : réservé à l'admin (la personne du poste). */
  @Post("claude-code")
  @UseGuards(AdminGuard)
  useClaudeCode() {
    return this.setup.useClaudeCode();
  }
}
