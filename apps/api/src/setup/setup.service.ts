import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { aiModels, projects, type Database } from "@studio/db";
import { and, count, eq } from "drizzle-orm";
import { AiService } from "../ai/ai.service";
import { currentUserId } from "../auth/request-context";
import { DATABASE } from "../database/database.module";
import { claudeStatus } from "./claude-status";

/**
 * Les modèles Claude Code d'une installation neuve. Des alias, que la commande `claude` fait suivre au dernier modèle
 * de chaque famille : rien à mettre à jour quand une version sort.
 */
export const CLAUDE_STARTER_MODELS = [
  { openrouterId: "sonnet", label: "Claude Sonnet", description: "Le modèle de tous les jours : brief, plan, composition.", capabilities: ["vision", "tools", "structured"] as const },
  { openrouterId: "opus", label: "Claude Opus", description: "Le plus fort, appelé quand une étape échoue deux fois.", capabilities: ["vision", "tools", "structured"] as const },
];

/** L'écran de bienvenue : ce qui manque pour qu'une première création démarre, et le réglage en un clic. */
@Injectable()
export class SetupService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AiService) private readonly ai: AiService,
  ) {}

  async status() {
    const [claude, models, [{ clients }]] = await Promise.all([
      claudeStatus(),
      this.ai
        .resolveForCurrentUser()
        .then((resolved) => ({ ready: true as const, backend: resolved.backend, problem: null }))
        .catch((error: Error) => {
          if (!(error instanceof ConflictException)) throw error;
          return { ready: false as const, backend: null, problem: error.message };
        }),
      this.db.select({ clients: count() }).from(projects).where(eq(projects.ownerId, currentUserId())),
    ]);
    return {
      claude,
      openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      models,
      clients,
      /** Une création peut démarrer et il y a un client où la ranger. */
      ready: models.ready && clients > 0,
    };
  }

  /**
   * « Utiliser mon abonnement Claude » : les modèles Claude au catalogue, Sonnet par défaut et Opus en escalade
   * (sans écraser un choix déjà fait), et Claude Code comme moteur de la personne.
   */
  async useClaudeCode() {
    for (const model of CLAUDE_STARTER_MODELS) {
      await this.db
        .insert(aiModels)
        .values({ ...model, capabilities: [...model.capabilities], kind: "claude" })
        .onConflictDoNothing();
      // Un modèle de départ désactivé à la main est réactivé : sans lui, rien ne démarre.
      await this.db
        .update(aiModels)
        .set({ enabled: true, updatedAt: new Date() })
        .where(and(eq(aiModels.kind, "claude"), eq(aiModels.openrouterId, model.openrouterId)));
    }
    const defaults = await this.ai.getDefaults();
    await this.ai.saveDefaults({
      ...defaults,
      claudeModels: { build: "sonnet", escalation: "opus", ...defaults.claudeModels },
    });
    const mine = await this.ai.getMySettings();
    await this.ai.saveMySettings({ preferences: mine.preferences, agentBackend: "claude-code" });
    return this.status();
  }
}
