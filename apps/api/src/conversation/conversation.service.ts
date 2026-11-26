import { readdir, readFile } from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import { projects, renders, type Database } from "@studio/db";
import { cadrageSchema, parseCharter, parseJsonAnswer, resolveWorkspaceDir, type GenerationStep } from "@studio/shared";
import type { Storage } from "@studio/storage";
import { and, eq, isNull } from "drizzle-orm";
import { CreationsService } from "../creations/creations.service";
import { JobsService } from "../creations/jobs.service";
import { listRenders } from "../creations/renders";
import { resolveVideoFile } from "../creations/workspace-files";
import { DATABASE } from "../database/database.module";
import { STORAGE } from "../storage/storage.module";
import { buildConversation, type ConversationJob, type StepFiles } from "./conversation";

/** Le fichier markdown que chaque étape fait relire, dans l'ordre de préférence. */
const MARKDOWN: Partial<Record<GenerationStep, string[]>> = {
  brief: ["BRIEF.md"],
  footage: ["FOOTAGE.md"],
  storyboard: ["SCRIPT.md", "STORYBOARD.md"],
};

@Injectable()
export class ConversationService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(CreationsService) private readonly creations: CreationsService,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  async get(id: string) {
    const creation = await this.creations.get(id);
    const rows = await this.jobs.listForCreation(id);
    // Le fil raconte les étapes de Claude ; les rendus apparaissent par leur résultat (la livraison).
    const jobs: ConversationJob[] = rows
      .flatMap((row) => (row.kind === "claude" && row.step && !row.iterationId ? [{ ...row, step: row.step }] : []))
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        step: row.step,
        status: row.status,
        feedback: typeof (row.input as { feedback?: unknown })?.feedback === "string" ? ((row.input as { feedback: string }).feedback || null) : null,
        resultText: row.resultText,
        createdAt: row.createdAt.toISOString(),
      }))
      .reverse();
    const last = jobs.filter((job) => job.kind === "claude").at(-1);
    // `listForCreation` rend les jobs du plus récent au plus ancien : le premier rendu est le dernier lancé.
    const renderRow = rows.find((row) => row.kind === "render" && !row.iterationId);
    const renderJob = renderRow ? { id: renderRow.id, status: renderRow.status } : null;
    const read = (path: string) => {
      const file = resolveVideoFile(resolveWorkspaceDir(), creation.slug, path);
      return file ? readFile(file, "utf8").catch(() => null) : Promise.resolve(null);
    };
    const url = (path: string, version: string) => `/api/creations/${id}/files/${path}?v=${version}`;

    const review: StepFiles = {};
    if (last?.status === "waiting_review") {
      // Le plan d'une vidéo muette se relit par ses scènes (STORYBOARD.md), pas par un script de voix vide.
      const silent = (await read("audio_meta.json")) === null && !(await read("STORYBOARD.json"))?.includes('"voice": true');
      review.silent = silent;
      const candidates = last.step === "storyboard" && silent ? ["STORYBOARD.md", "SCRIPT.md"] : (MARKDOWN[last.step] ?? []);
      for (const path of candidates) {
        review.markdown = await read(path);
        if (review.markdown) break;
      }
      if (last.step === "cadrage") {
        const raw = await read("CADRAGE.json");
        review.cadrage = raw ? parseJsonAnswer(raw, cadrageSchema).value : null;
      }
      if (last.step === "storyboard") {
        const dir = resolveVideoFile(resolveWorkspaceDir(), creation.slug, "planche");
        const names = dir ? await readdir(dir).catch(() => [] as string[]) : [];
        review.frames = names.filter((name) => /\.(png|jpe?g)$/i.test(name)).sort().map((name) => url(`planche/${name}`, last.id));
      }
      if (last.step === "essai" && (await read("essai/essai.mp4")) !== null) review.video = url("essai/essai.mp4", last.id);
      if (last.step === "build" && (await read("snapshots/contact-sheet.jpg")) !== null) review.image = url("snapshots/contact-sheet.jpg", last.id);
      if (last.step === "media") review.audio = audioClips(await read("audio_meta.json")).map((clip) => ({ ...clip, src: url(clip.path, last.id) }));
    }

    const [latest] = await listRenders(this.db, this.storage, and(eq(renders.creationId, id), isNull(renders.iterationId))!);
    const index = latest?.storageKeys.findIndex((key) => /\.(mp4|webm|mov|png|jpe?g)$/i.test(key)) ?? -1;
    const render = latest && index >= 0 ? { src: latest.urls[index], kind: /\.(mp4|webm|mov)$/i.test(latest.storageKeys[index]) ? ("video" as const) : ("image" as const) } : null;

    const [project] = await this.db.select({ name: projects.name, charter: projects.charter }).from(projects).where(eq(projects.id, creation.projectId));
    const suggestions = parseCharter(project?.charter).suggestions.filter((item) => item.creationId === id);

    return buildConversation({
      creation: { id: creation.id, projectId: creation.projectId, type: creation.type, brief: creation.brief as Record<string, unknown>, createdAt: creation.createdAt.toISOString() },
      jobs,
      review,
      render,
      renderJob,
      suggestions,
      client: project?.name,
    });
  }
}

/** Les pistes de `audio_meta.json` : la musique, puis chaque voix. */
export function audioClips(raw: string | null): { path: string; label: string }[] {
  if (!raw) return [];
  try {
    const meta = JSON.parse(raw) as { bgm?: { path?: unknown } | null; voices?: { path?: unknown; text?: unknown }[] };
    const clips: { path: string; label: string }[] = [];
    if (typeof meta.bgm?.path === "string") clips.push({ path: meta.bgm.path, label: "Musique" });
    for (const voice of meta.voices ?? []) {
      if (typeof voice.path === "string") clips.push({ path: voice.path, label: typeof voice.text === "string" ? `Voix : « ${voice.text.slice(0, 80)} »` : "Voix" });
    }
    return clips;
  } catch {
    return [];
  }
}
