import { homedir } from "node:os";
import { join } from "node:path";
import { assets, createJobReporter, creations, jobs, projects, type Database, type Publish } from "@studio/db";
import {
  BLOCKS_STEPS,
  addSuggestions,
  charterVoice,
  clientContext,
  parseCharter,
  CHECKPOINT_STEPS,
  isShotStep,
  REALISTIC_BUDGET_EUR,
  USD_PER_EUR,
  isVariablesDiffEmpty,
  modelSlotFor,
  nextStep,
  SLIDE_COUNT,
  usesBlocks,
  type AgentBackend,
  type AgentChoice,
  type ClaudeJob,
  type StudioEvent,
} from "@studio/shared";
import type { Storage } from "@studio/storage";
import { and, eq, isNull, or } from "drizzle-orm";
import { agentEnv } from "./agent-env";
import type { AgentRunner, AgentTurnResult } from "./agents/types";
import { runBlocksStep, runCommand } from "./blocks";
import { runCadrage } from "./cadrage";
import { suggestRules } from "./rule-suggest";
import { grantedDirs, grantedDirsNote, stringsOf } from "./granted-dirs";
import { addUsage, type ChatTransport, type Escalation } from "./structured";
import type { RunnerConfig } from "./config";
import type { OpenrouterProxy } from "./openrouter-proxy";
import { buildPrompt } from "./prompt";
import { commitCheckpoint, ensureVideoFolder, missingStepOutputs, storyboardAudio, templateVariablesGap, writeStudioEnv } from "./workspace";

export type ProcessDeps = {
  config: RunnerConfig;
  db: Database;
  storage: Pick<Storage, "downloadToFile">;
  publish: Publish;
  /** Queues the next step when a step without checkpoint succeeds. */
  enqueueNext: (job: Omit<ClaudeJob, "jobId">) => Promise<void>;
  /** The runner of a backend, or null when this environment does not offer it. */
  runnerFor: (backend: AgentBackend) => AgentRunner | null;
  /** Hands out the OpenRouter tokens of `scripts/audio.mjs`; null when no key is configured. */
  proxy: Pick<OpenrouterProxy, "grant"> | null;
  /**
   * The blocks engine's structured calls on Claude Code (`claude -p` on the person's subscription); null when this
   * environment has no `claude` command. On OpenCode they go to OpenRouter through the proxy.
   */
  claudeChat?: ChatTransport | null;
};

/**
 * The engine and model of a job, from its owner's settings frozen into it when it was queued (the slot of its step,
 * or `edit`). Null when those settings name no model for that slot: the runner chooses none itself.
 */
export function agentFor(job: Pick<ClaudeJob, "ai" | "step" | "mode">): AgentChoice | null {
  const model = job.ai?.models[modelSlotFor(job)];
  return job.ai && model ? { backend: job.ai.backend, model } : null;
}

/**
 * The job's escalation model, the stronger one a step falls back to after two failures, and its visual check's
 * model, which reads the contact sheet: both from the owner's settings, of the job's engine. Null: no escalation (or
 * the escalation model is the one that failed), no visual check.
 */
export function slotModelsFor(job: Pick<ClaudeJob, "ai" | "step" | "mode">): { escalation: string | null; visual: string | null } {
  const own = agentFor(job)?.model;
  const escalation = job.ai?.models.escalation ?? null;
  return { escalation: escalation && escalation !== own ? escalation : null, visual: job.ai?.models.visual ?? null };
}

/** What `npm run check` found wrong in an agent's build, sent back to it. */
export function checkRepairPrompt(dir: string, output: string): string {
  return [
    `Le studio a relancé \`npm run check -- ${dir}\` après ton build : il échoue.`,
    "",
    "```",
    output.trim(),
    "```",
    "",
    `Corrige les compositions de \`${dir}\` jusqu'à ce que \`npm run check -- ${dir}\` passe sans erreur (lance-le au premier plan et attends sa sortie), sans changer ce qui n'est pas en cause, puis reprends la planche de snapshots. Termine par le résultat du check.`,
  ].join("\n");
}

type Turn = (input: { prompt: string; sessionId: string | null; model: string }) => Promise<AgentTurnResult>;

/**
 * The studio runs `check` itself after an agent's build. A failure goes back to the same session; the second one
 * to the escalation model, in the same session; the third fails the step. The turns' costs add up.
 */
export async function verifyBuild({
  job,
  config,
  env,
  report,
  turn,
  first,
  model,
  escalationModel,
}: {
  job: ClaudeJob;
  config: Pick<RunnerConfig, "workspaceDir" | "timeoutMs">;
  /** Environment of `npm run check`. */
  env: Record<string, string>;
  report: { event: (event: StudioEvent) => Promise<void> };
  turn: Turn;
  first: AgentTurnResult;
  model: string;
  escalationModel: string | null;
}): Promise<{ result: AgentTurnResult; escalation?: Escalation }> {
  const dir = `videos/${job.slug}`;
  const ctx = { workspaceDir: config.workspaceDir, env, onEvent: (event: StudioEvent) => report.event(event) };
  let result = first;
  let escalation: Escalation | undefined;
  for (let failures = 0; ; failures++) {
    const check = await runCommand(ctx, "npm", ["run", "check", "--", dir], config.timeoutMs);
    if (check.code === 0) return { result, escalation };
    const output = check.output.length > 4000 ? `…${check.output.slice(-4000)}` : check.output;
    const escalating = failures === 1;
    const next = escalating ? escalationModel : model;
    if (failures >= 2 || !next) {
      return { result: { ...result, ok: false, resultText: `Le check HyperFrames échoue toujours après le build :\n${output}` }, escalation };
    }
    await report.event({
      kind: "log",
      level: "info",
      text: escalating ? `Escalade : deuxième check en échec, ${next} reprend le build.` : "Check en échec après le build : l'agent corrige.",
    });
    const fix = await turn({ prompt: checkRepairPrompt(dir, output), sessionId: result.sessionId, model: next });
    if (escalating) escalation = { model: next, costUsd: fix.costUsd ?? 0 };
    result = {
      ...fix,
      sessionId: fix.sessionId ?? result.sessionId,
      costUsd: result.costUsd === undefined && fix.costUsd === undefined ? undefined : (result.costUsd ?? 0) + (fix.costUsd ?? 0),
      usage: addUsage(result.usage, fix.usage),
    };
    if (!fix.ok) return { result, escalation };
  }
}

/**
 * The campaign's assets and the création's own uploads land in `videos/<slug>/assets/uploads/`; the footage
 * or music of another création of the project does not.
 */
async function syncAssets(deps: ProcessDeps, projectId: string, creationId: string, slug: string) {
  const rows = await deps.db
    .select()
    .from(assets)
    .where(and(eq(assets.projectId, projectId), or(isNull(assets.creationId), eq(assets.creationId, creationId))));
  for (const asset of rows) {
    const target = join(deps.config.workspaceDir, "videos", slug, "assets", "uploads", asset.filename);
    await deps.storage.downloadToFile(asset.storageKey, target);
  }
}

/**
 * Les règles durables d'un retour, ajoutées aux suggestions de la charte du client (relue juste avant l'écriture :
 * la page du client a pu la changer entre-temps). Ne fait jamais échouer l'étape.
 */
export async function rememberRules(
  deps: Pick<ProcessDeps, "db">,
  projectId: string,
  client: string,
  creation: { id: string; name: string },
  feedback: string,
  ctx: Parameters<typeof suggestRules>[0],
) {
  try {
    if (!ctx.chat && !ctx.openrouter) return;
    const [current] = await deps.db.select({ charter: projects.charter }).from(projects).where(eq(projects.id, projectId));
    const before = parseCharter(current?.charter);
    const known = [...before.rules.map((rule) => rule.text), ...before.suggestions.map((item) => item.text)];
    const found = await suggestRules(ctx, { client, feedback, known });
    if (!found.length) return;
    const [fresh] = await deps.db.select({ charter: projects.charter }).from(projects).where(eq(projects.id, projectId));
    const charter = addSuggestions(parseCharter(fresh?.charter), found, { creationId: creation.id, source: creation.name, at: new Date().toISOString() });
    await deps.db.update(projects).set({ charter }).where(eq(projects.id, projectId));
    await ctx.onEvent({ kind: "log", level: "info", text: `Règle proposée pour ${client} : ${found.join(" ; ")}` });
  } catch (error) {
    console.warn(`[claude-runner] règles du client non repérées : ${(error as Error).message}`);
  }
}

export async function processClaudeJob(job: ClaudeJob, deps: ProcessDeps): Promise<void> {
  const { config, db } = deps;
  const report = createJobReporter(db, deps.publish, job.jobId);

  const [row] = await db
    .select({ creation: creations, project: projects })
    .from(creations)
    .innerJoin(projects, eq(projects.id, creations.projectId))
    .where(eq(creations.id, job.creationId));
  if (!row) throw new Error(`creation ${job.creationId} not found`);
  const { creation, project } = row;
  const setCreation = (values: Partial<typeof creations.$inferInsert>) =>
    db.update(creations).set({ ...values, updatedAt: new Date() }).where(eq(creations.id, creation.id));

  await report.status("running");
  // The job's media calls (voice, music) go through the proxy with this token, which also adds up their cost.
  const media = deps.proxy?.grant({ track: true }) ?? null;
  try {
    await ensureVideoFolder(config.workspaceDir, job.slug, creation);
    await syncAssets(deps, project.id, creation.id, job.slug);
    // The supplied images go to fal as references only when the user said so when creating the realistic video.
    const references = creation.brief.referenceConsent === true;
    // La voix de la charte du client passe avant celle des réglages, quand elle est faite pour le même modèle.
    const charter = parseCharter(project.charter);
    const voice = charterVoice(charter, job.ai?.media.ttsModel);
    const mediaChoice = job.ai?.media && voice ? { ...job.ai.media, ttsVoice: voice } : job.ai?.media;
    await writeStudioEnv(config.workspaceDir, job.slug, mediaChoice, media ?? undefined, {
      prices: job.ai?.prices,
      references,
      budgetUsd: creation.type === "realistic" ? (job.ai?.media.budgetEur ?? REALISTIC_BUDGET_EUR) * USD_PER_EUR : undefined,
    });

    // A silent video has nothing to produce in the media step: no Claude turn, straight to the build.
    if (job.step === "media" && !job.feedback && (await storyboardAudio(config.workspaceDir, job.slug)) === "aucun") {
      await report.event({ kind: "log", level: "info", text: "Storyboard sans voix ni musique (studio_audio: aucun) : étape sautée." });
      await report.status("succeeded", { resultText: "Vidéo muette : aucun média à produire." });
      // L'étape d'après dans le parcours : l'essai s'il y en a un, sinon la composition.
      const after = nextStep("media", creation) ?? "build";
      await setCreation({ currentStep: after });
      await deps.enqueueNext({ creationId: creation.id, slug: job.slug, step: after, ai: job.ai });
      return;
    }

    if (job.mode === "edit") await commitCheckpoint(config.workspaceDir, job.slug, `${job.slug}: édition manuelle`);
    // Le client tel que Claude le lit partout : nom, contexte, puis sa charte (couleurs, polices, logo, règles).
    const campaign = clientContext(project);

    // Only what the person typed opens a folder: the brief, the project, and every comment on this création, so a
    // folder named in one comment stays open for the next.
    const creationJobs = await db.select({ input: jobs.input }).from(jobs).where(eq(jobs.creationId, creation.id));
    const allowedDirs = await grantedDirs([...stringsOf(creation.brief), campaign, job.feedback ?? "", ...stringsOf(creationJobs.map((row) => row.input.feedback))]);
    const dirsNote = grantedDirsNote(allowedDirs, job.slug);
    if (allowedDirs.length) await report.event({ kind: "log", level: "info", text: `Dossiers ouverts à l'agent : ${allowedDirs.join(", ")}` });

    // The model of the step comes from the owner's settings, whatever the engine: the runner chooses none itself.
    const chosen = agentFor(job);
    if (!chosen) {
      const engine = job.ai?.backend === "claude-code" ? "Claude Code" : "OpenCode";
      const text = `Aucun modèle ${engine} pour l'étape « ${modelSlotFor(job)} » : choisis-le dans les réglages IA ou dans les modèles par défaut.`;
      await report.event({ kind: "log", level: "error", text });
      await report.status("failed", { resultText: text });
      return;
    }
    const agent: AgentChoice = chosen;
    const slots = slotModelsFor(job);
    // Un retour de la personne peut dire une préférence durable du client : elle est proposée à la charte.
    if (job.feedback?.trim()) {
      await rememberRules(deps, project.id, project.name, creation, job.feedback, {
        model: agent.model,
        chat: agent.backend === "claude-code" ? deps.claudeChat : null,
        openrouter: media ? { baseUrl: media.baseUrl, token: media.token } : null,
        timeoutMs: Math.min(config.timeoutMs, 120_000),
        onEvent: (event) => report.event(event),
      });
    }
    let result: AgentTurnResult;
    let escalation: Escalation | undefined;
    // Une étape de relecture qui n'avait rien à montrer (essai d'une vidéo courte) enchaîne sans s'arrêter.
    let skipped = false;
    if (job.step === "cadrage") {
      // Le réalisateur cadre la demande : un appel structuré, quel que soit le moteur, puis CADRAGE.json à relire.
      const onClaudeCode = agent.backend === "claude-code";
      if (onClaudeCode && !deps.claudeChat) {
        const text = "Le cadrage ne trouve pas la commande claude sur ce poste : installe Claude Code et connecte-le, ou passe sur OpenCode.";
        await report.event({ kind: "log", level: "error", text });
        await report.status("failed", { resultText: text, backend: agent.backend, model: agent.model });
        return;
      }
      const cadrage = await runCadrage(
        {
          openrouter: media ? { baseUrl: media.baseUrl, token: media.token } : null,
          chat: onClaudeCode ? deps.claudeChat : undefined,
          timeoutMs: config.timeoutMs,
          onEvent: (event) => report.event(event),
          videoDir: join(config.workspaceDir, "videos", job.slug),
          model: agent.model,
          escalationModel: slots.escalation,
        },
        { campaign, brief: creation.brief, type: creation.type, format: `${creation.width ?? 1080}×${creation.height ?? 1920}` },
      );
      result = { ok: cadrage.ok, sessionId: null, resultText: cadrage.resultText, usage: cadrage.usage, costUsd: cadrage.costUsd };
      escalation = cadrage.escalation;
      if (!cadrage.ok) await report.event({ kind: "log", level: "error", text: cadrage.resultText });
    } else if (usesBlocks(creation) && BLOCKS_STEPS.includes(job.step) && job.mode !== "edit") {
      // The blocks engine: structured calls and code, no agent turn and no session, but for a custom scene. On Claude
      // Code its calls go through `claude -p`, on OpenCode to OpenRouter through the job's proxy token.
      const onClaudeCode = agent.backend === "claude-code";
      if (onClaudeCode && !deps.claudeChat) {
        const text = "Le moteur blocs ne trouve pas la commande claude sur ce poste : installe Claude Code et connecte-le, ou passe sur OpenCode.";
        await report.event({ kind: "log", level: "error", text });
        await report.status("failed", { resultText: text, backend: agent.backend, model: agent.model });
        return;
      }
      const sceneRunner = deps.runnerFor(agent.backend);
      const step = await runBlocksStep({
        workspaceDir: config.workspaceDir,
        slug: job.slug,
        step: job.step,
        format: {
          width: creation.width ?? 1080,
          height: creation.height ?? 1920,
          durationSeconds: creation.durationSeconds,
          frames: creation.type === "carousel" ? (creation.slideCount ?? SLIDE_COUNT.default) : creation.type === "image" ? 1 : null,
          realistic: creation.type === "realistic",
        },
        shots: { only: job.only, pass: job.pass, confirmBudget: job.confirmBudget, budgetEur: job.ai?.media.budgetEur, references },
        campaign,
        creation: { type: creation.type, kind: creation.kind, brief: creation.brief },
        feedback: job.feedback,
        model: agent.model,
        escalationModel: slots.escalation,
        visualModel: slots.visual,
        openrouter: media ? { baseUrl: media.baseUrl, token: media.token } : null,
        chat: onClaudeCode ? deps.claudeChat : undefined,
        env: agentEnv({ home: homedir(), tmp: config.agentTmpDir }, {}),
        timeoutMs: config.timeoutMs,
        onEvent: (event) => report.event(event),
        customScene: sceneRunner
          ? async (prompt) => {
              const turn = await sceneRunner.run({ prompt: prompt + dirsNote, sessionId: null, model: agent.model, cwd: config.workspaceDir, timeoutMs: config.timeoutMs, allowedDirs, onEvent: (event) => report.event(event) });
              return { ok: turn.ok, resultText: turn.resultText, usage: turn.usage, costUsd: turn.costUsd };
            }
          : undefined,
      });
      result = { ok: step.ok, sessionId: null, resultText: step.resultText, usage: step.usage, costUsd: step.costUsd };
      escalation = step.escalation;
      skipped = step.skipped === true;
      if (!step.ok && step.resultText) await report.event({ kind: "log", level: "error", text: step.resultText });
    } else {
      const prompt = await buildPrompt(config.promptsDir, {
        step: job.step,
        type: creation.type,
        kind: creation.kind,
        slug: job.slug,
        workflow: creation.workflow,
        brief: creation.brief,
        width: creation.width,
        height: creation.height,
        durationSeconds: creation.durationSeconds,
        slideCount: creation.slideCount,
        campaign,
        feedback: job.feedback,
      });
      const runner = deps.runnerFor(agent.backend);
      if (!runner) {
        const text = `Le backend « ${agent.backend} » n'est pas disponible dans cet environnement.`;
        await report.event({ kind: "log", level: "error", text });
        await report.status("failed", { resultText: text, backend: agent.backend, model: agent.model });
        return;
      }
      // A new session for every step, fed by the validated files on disk: only a comment on the same step (a review
      // comment, an editor change) resumes it, and only on the backend that opened it.
      const sameBackend = (creation.sessionBackend ?? "claude-code") === agent.backend;
      const turn = (input: { prompt: string; sessionId: string | null; model: string }) =>
        runner.run({ ...input, cwd: config.workspaceDir, timeoutMs: config.timeoutMs, allowedDirs, onEvent: (event) => report.event(event) });
      result = await turn({ prompt: prompt + dirsNote, sessionId: job.feedback && sameBackend ? (job.resumeSessionId ?? creation.claudeSessionId) : null, model: agent.model });
      if (result.ok && job.step === "build") {
        const env = agentEnv({ home: homedir(), tmp: config.agentTmpDir }, {});
        const verified = await verifyBuild({ job, config, env, report, turn, first: result, model: agent.model, escalationModel: slots.escalation });
        result = verified.result;
        escalation = verified.escalation;
      }
    }
    const mediaCost = (await media?.costUsd()) ?? 0;
    if (mediaCost > 0) await report.event({ kind: "log", level: "info", text: `Coût des appels OpenRouter du job (voix, musique, storyboard du moteur blocs) : ${mediaCost.toFixed(4)} $` });
    if (isShotStep(job.step) && result.costUsd) await report.event({ kind: "log", level: "info", text: `Coût estimé des générations fal du job : ${result.costUsd.toFixed(4)} $` });
    const usage = {
      backend: agent.backend,
      model: agent.model,
      costUsd: result.costUsd === undefined && mediaCost === 0 ? null : (result.costUsd ?? 0) + mediaCost,
      inputTokens: result.usage ? result.usage.inputTokens + result.usage.cacheReadTokens + result.usage.cacheCreationTokens : null,
      outputTokens: result.usage?.outputTokens ?? null,
      escalationModel: escalation?.model ?? null,
      escalationCostUsd: escalation?.costUsd ?? null,
    };

    if (result.sessionId) {
      await setCreation({ claudeSessionId: result.sessionId, sessionBackend: agent.backend });
    }
    if (!result.ok) {
      await report.status("failed", { ...usage, claudeSessionId: result.sessionId, resultText: result.resultText });
      return;
    }

    const missing = skipped ? [] : await missingStepOutputs(config.workspaceDir, job.slug, creation.type, job.step);
    if (missing.length > 0) {
      const text = `Étape « ${job.step} » sans livrable : ${missing.join(", ")} absent de videos/${job.slug}.`;
      await report.event({ kind: "log", level: "error", text });
      await report.status("failed", { ...usage, claudeSessionId: result.sessionId, resultText: text });
      return;
    }

    let resultText = result.resultText;
    if (job.step === "build" && creation.kind === "template") {
      // The review stays open: asking for a change is how the user gets the contract declared.
      const gap = await templateVariablesGap(config.workspaceDir, job.slug);
      const warning =
        typeof gap === "string"
          ? gap
          : isVariablesDiffEmpty(gap)
            ? null
            : `La composition ne déclare pas les variables validées. Manquantes : ${gap.missing.join(", ") || "aucune"} ; en trop : ${gap.extra.join(", ") || "aucune"} ; type changé : ${gap.changed.join(", ") || "aucun"}.`;
      if (warning) {
        await report.event({ kind: "log", level: "error", text: warning });
        resultText = `${warning}\n\n${resultText ?? ""}`.trim();
      }
    }

    if (job.mode === "edit") {
      await commitCheckpoint(config.workspaceDir, job.slug, `${job.slug}: édition Claude`);
      await report.status("succeeded", { ...usage, claudeSessionId: result.sessionId, resultText });
      return;
    }

    await commitCheckpoint(config.workspaceDir, job.slug, `${job.slug}: ${job.step}${job.feedback ? " (retour)" : ""}`);
    const checkpoint = CHECKPOINT_STEPS.includes(job.step) && !skipped;
    await report.status(checkpoint ? "waiting_review" : "succeeded", {
      ...usage,
      claudeSessionId: result.sessionId,
      resultText,
    });

    const next = nextStep(job.step, creation);
    if (!checkpoint && next) {
      await setCreation({ currentStep: next });
      await deps.enqueueNext({ creationId: creation.id, slug: job.slug, step: next, ai: job.ai });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await report.event({ kind: "log", level: "error", text: message });
    await report.status("failed", { resultText: message });
    throw error;
  } finally {
    media?.revoke();
  }
}
