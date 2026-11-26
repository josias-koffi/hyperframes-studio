import { z } from "zod";
import { SLIDE_COUNT, STILL_TIME, carouselTimes, type CreationKind, type CreationType } from "./creations";
import { resolvedAiSchema } from "./agents";

/**
 * The cadrage of a création, one Claude turn per step. A checkpoint step stops and
 * waits for the user: approving moves to the next step, a comment resumes the
 * same session (`claude --resume`) on the same step.
 */
export const GENERATION_STEPS = ["cadrage", "brief", "footage", "variables", "storyboard", "keyframes", "shots", "media", "essai", "build"] as const;
export type GenerationStep = (typeof GENERATION_STEPS)[number];

/**
 * The steps of a realistic création that generate its shots with fal (`scripts/shots.mjs`): an image per shot, then
 * a video from each image. No agent model runs them.
 */
export const SHOT_STEPS = ["keyframes", "shots"] as const satisfies readonly GenerationStep[];
export type ShotStep = (typeof SHOT_STEPS)[number];

/** The steps an agent or a structured call runs: each has a model slot. */
export const AGENT_STEPS = ["cadrage", "brief", "footage", "variables", "storyboard", "media", "essai", "build"] as const satisfies readonly Exclude<GenerationStep, ShotStep>[];
export type AgentStep = (typeof AGENT_STEPS)[number];

export const isShotStep = (step: GenerationStep): step is ShotStep => (SHOT_STEPS as readonly GenerationStep[]).includes(step);

export const CHECKPOINT_STEPS: readonly GenerationStep[] = ["cadrage", "footage", "variables", "storyboard", "keyframes", "shots", "essai", "build"];

export interface CreationShape {
  type: CreationType;
  kind: CreationKind;
  /** Only `footage` is read: the uploaded source video, analysed before the storyboard. */
  brief?: Record<string, unknown>;
}

export function hasFootage({ type, brief }: CreationShape): boolean {
  return type === "video" && typeof brief?.footage === "string" && brief.footage !== "";
}

/**
 * The blocks engine (`brief.engine: "blocks"`, anything but a video made from footage): the storyboard is a
 * validated `STORYBOARD.json` written by a structured call, the media step runs `scripts/audio.mjs` directly and the
 * build assembles the blocks by code (an image, which has no storyboard step, writes it at its build). No agent turn
 * after the brief, so a cheap model is enough.
 */
export function usesBlocks(creation: CreationShape): boolean {
  // A realistic video is always assembled from blocks, its generated shots in a video block.
  if (creation.type === "realistic") return true;
  // A template's variables are shown by block props (`scenes[].variables`); a still has one scene per slide.
  return creation.brief?.engine === "blocks" && !hasFootage(creation);
}

/**
 * Steps the blocks engine runs itself: structured calls (brief, variables, storyboard) and code (media, build). Only
 * an edit asked from the editor, and a custom scene, stay agent turns.
 */
export const BLOCKS_STEPS: readonly GenerationStep[] = ["brief", "variables", "storyboard", "keyframes", "shots", "media", "essai", "build"];

/**
 * Steps a création goes through: only a video made from uploaded footage analyses it, only a
 * template proposes variables, only a realistic video generates shots, only a video has a soundtrack,
 * and a single image goes straight from the brief to the build.
 */
export function stepsFor(creation: CreationShape): readonly GenerationStep[] {
  const { type, kind } = creation;
  return GENERATION_STEPS.filter((step) => {
    // Le cadrage du réalisateur : seulement pour une création lancée en une phrase depuis l'accueil.
    if (step === "cadrage") return creation.brief?.cadrage === true;
    if (step === "footage") return hasFootage(creation);
    // L'essai d'abord : une vidéo lancée depuis l'accueil, assemblée en blocs, montre ~15 s avant la composition complète.
    if (step === "essai") return type === "video" && creation.brief?.cadrage === true && usesBlocks(creation);
    if (step === "variables") return kind === "template" && type !== "realistic";
    if (isShotStep(step)) return type === "realistic";
    if (step === "media") return type === "video" || type === "realistic";
    if (step === "storyboard") return type !== "image";
    return true;
  });
}

export function nextStep(step: GenerationStep, creation: CreationShape): GenerationStep | null {
  const steps = stepsFor(creation);
  return steps[steps.indexOf(step) + 1] ?? null;
}

/** A shot is first drafted with a cheap video model; only the shots the user keeps get the final model. */
export const SHOT_PASSES = ["draft", "final"] as const;
export type ShotPass = (typeof SHOT_PASSES)[number];

export const JOB_STATUSES = ["queued", "running", "waiting_review", "succeeded", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);

/** Jobs enqueued before créations existed carry `projectId`, which became the création id. */
function legacyProjectId(value: unknown): unknown {
  if (value && typeof value === "object" && !("creationId" in value) && "projectId" in value)
    return { ...value, creationId: (value as { projectId: unknown }).projectId };
  return value;
}

export const claudeJobSchema = z.preprocess(
  legacyProjectId,
  z.object({
    jobId: z.string().uuid(),
    creationId: z.string().uuid(),
    /** Folder name under `<workspace>/videos/`. */
    slug: slugSchema,
    step: z.enum(GENERATION_STEPS),
    /** Free-form feedback from the review UI; resumes the previous session when set. */
    feedback: z.string().max(10_000).optional(),
    /** Agent session to resume (Claude Code `--resume`, or an OpenCode session id). */
    resumeSessionId: z.string().optional(),
    /**
     * `edit`: a change asked from the editor on a built création. It ends `succeeded`, with no review and no next
     * step, and the manual edits made before it get their own commit.
     */
    mode: z.enum(["edit"]).optional(),
    /** The owner's resolved AI settings; jobs enqueued before them run on Claude Code with the runner's models. */
    ai: resolvedAiSchema.optional(),
    /** Keyframes or shots: only these scenes are generated again (a regenerated shot, the final pass). */
    only: z.array(z.string().regex(/^s[0-9]{1,2}$/)).min(1).max(20).optional(),
    /** Shots: `final` generates the chosen shots again with the final video model, after the cheap draft. */
    pass: z.enum(SHOT_PASSES).optional(),
    /** Shots: the user accepted to go over the création's budget. */
    confirmBudget: z.boolean().optional(),
  }),
);
export type ClaudeJob = z.infer<typeof claudeJobSchema>;

/** `pdf` = the slides of a carousel as PNG files plus one PDF assembling them. */
export const RENDER_FORMATS = ["mp4", "webm", "mov", "gif", "png", "pdf"] as const;
export type RenderFormat = (typeof RENDER_FORMATS)[number];

export const VIDEO_FORMATS: readonly RenderFormat[] = ["mp4", "webm", "mov", "gif"];

export function allowedFormats(type: CreationType): readonly RenderFormat[] {
  if (type === "image") return ["png"];
  if (type === "realistic") return ["mp4", "webm", "mov", "png"];
  if (type === "carousel") return ["pdf", "png"];
  return ["mp4", "webm", "mov", "gif", "png"];
}

export interface RenderRequest {
  format: RenderFormat;
  at?: number[];
}

/** What a création delivers once its build is approved, and what its iterations render. */
export function deliverableFor(creation: { type: CreationType; slideCount?: number | null }): RenderRequest {
  if (creation.type === "image") return { format: "png", at: [STILL_TIME] };
  if (creation.type === "carousel") return { format: "pdf", at: carouselTimes(creation.slideCount ?? SLIDE_COUNT.default) };
  return { format: "mp4" };
}

export const renderJobSchema = z.preprocess(
  legacyProjectId,
  z.object({
    jobId: z.string().uuid(),
    creationId: z.string().uuid(),
    slug: slugSchema,
    format: z.enum(RENDER_FORMATS).default("mp4"),
    /** Template render: the output is filed under this iteration, not under the création's exports. */
    iterationId: z.string().uuid().optional(),
    /** Template instantiation: values keyed by variable id (`render --variables-file`). */
    variables: z.record(z.string(), z.unknown()).optional(),
    /** For `png` and `pdf`: timestamps (seconds) captured with `hyperframes snapshot --at`. */
    at: z.array(z.number().nonnegative()).max(30).optional(),
    /** For `png` without `at`: how many images, spread over the composition by the worker. */
    frames: z.number().int().min(1).max(10).optional(),
  }),
);
export type RenderJob = z.infer<typeof renderJobSchema>;
