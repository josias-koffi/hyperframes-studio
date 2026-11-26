import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { assets, type Database, type JobBus } from "@studio/db";
import { clientTaskChannel, QUEUES, settleSuggestion, type CharterImportResult, type CharterImportTask, type CharterSource } from "@studio/shared";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { AiService } from "../ai/ai.service";
import { currentUserId } from "../auth/request-context";
import { DATABASE } from "../database/database.module";
import { JOB_BUS } from "../queues/queues.module";
import { ProjectsService } from "./projects.service";

type TaskState = { projectId: string; ownerId: string; result: CharterImportResult | null; at: number };

/** Combien de temps un résultat d'import reste lisible : la page le relit toutes les deux secondes. */
const KEEP_MS = 30 * 60_000;

/**
 * Les deux chemins par lesquels Claude remplit une charte : l'import (une source lue par le runner, dont le résultat
 * attend ici que la page le relise), et les règles repérées dans les retours, que la personne retient ou écarte.
 */
@Injectable()
export class CharterService {
  private readonly tasks = new Map<string, TaskState>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(JOB_BUS) private readonly bus: JobBus,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(ProjectsService) private readonly projects: ProjectsService,
  ) {}

  /** Lance l'import et rend l'identifiant de la tâche ; le résultat arrive par `importResult`. */
  async startImport(projectId: string, source: CharterSource): Promise<{ taskId: string }> {
    await this.projects.get(projectId);
    const ai = await this.ai.resolveForCurrentUser();
    let resolved: CharterImportTask["source"];
    if (source.kind === "asset") {
      const [asset] = await this.db
        .select()
        .from(assets)
        .where(and(eq(assets.id, source.assetId), eq(assets.ownerId, currentUserId()), eq(assets.projectId, projectId)));
      if (!asset) throw new NotFoundException("fichier introuvable pour ce client");
      resolved = { kind: "file", storageKey: asset.storageKey, contentType: asset.contentType, filename: asset.filename };
    } else resolved = source;

    const taskId = randomUUID();
    const state: TaskState = { projectId, ownerId: currentUserId(), result: null, at: Date.now() };
    this.tasks.set(taskId, state);
    this.forgetOld();
    const unsubscribe = await this.bus.subscribe(clientTaskChannel(taskId), (message) => {
      state.result = JSON.parse(message) as CharterImportResult;
      unsubscribe();
    });
    await this.bus.add(QUEUES.client, "charter-import", { taskId, projectId, ai, source: resolved } satisfies CharterImportTask, taskId);
    return { taskId };
  }

  /** Où en est un import : en cours, ou son résultat (à relire par la personne avant de l'appliquer). */
  importResult(projectId: string, taskId: string): { status: "running" } | ({ status: "done" } & CharterImportResult) {
    const state = this.tasks.get(taskId);
    if (!state || state.projectId !== projectId || state.ownerId !== currentUserId()) throw new NotFoundException("import introuvable");
    return state.result ? { status: "done", ...state.result } : { status: "running" };
  }

  /** Retient une règle proposée (elle rejoint la charte) ou l'écarte. */
  async settle(projectId: string, suggestionId: string, accept: boolean) {
    const project = await this.projects.get(projectId);
    if (!project.charter.suggestions.some((item) => item.id === suggestionId)) throw new BadRequestException("cette proposition n'existe plus");
    const charter = settleSuggestion(project.charter, suggestionId, accept);
    return this.projects.update(projectId, { charter }, { keepSuggestions: false });
  }

  private forgetOld() {
    const limit = Date.now() - KEEP_MS;
    for (const [id, state] of this.tasks) if (state.at < limit) this.tasks.delete(id);
  }
}
