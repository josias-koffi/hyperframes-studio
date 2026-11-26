import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  aspectOf,
  IMAGE_EXTENSIONS,
  isLibraryRef,
  LIBRARY_REF_PREFIX,
  REALISTIC_BUDGET_EUR,
  USD_PER_EUR,
  VIDEO_EXTENSIONS,
  shotKeyframePath,
  shotVideoPath,
  videoProp,
  type ShotPass,
  type ShotStep,
  assembleStills,
  assembleVideo,
  trialStoryboard,
  blocksCatalog,
  blockFamilyOf,
  blocksOfFamily,
  loadBlocks,
  blocksVariablesAnswerSchema,
  blocksVariablesJsonSchema,
  BINDABLE_VARIABLE_TYPES,
  briefDocJsonSchema,
  briefDocSchema,
  briefFormatLine,
  compositionVariablesSchema,
  CUSTOM_BLOCK,
  customScenePath,
  sceneCompositionId,
  parseJsonAnswer,
  parseStoryboard,
  renderBriefMd,
  renderScriptMd,
  renderStoryboardHtml,
  renderStoryboardMd,
  sceneMidpoints,
  soundCues,
  storyboardJsonSchema,
  applyVisualCorrections,
  visualReviewJsonSchema,
  visualReviewSchema,
  shotGuardJsonSchema,
  shotGuardSchema,
  type RefusedShot,
  type ShotGuardVerdict,
  type AssembledVideo,
  type ReviewedIssue,
  type AudioMeta,
  type BlockManifest,
  type BriefFormat,
  type CompositionVariable,
  type CreationKind,
  type CreationType,
  type GenerationStep,
  type LibraryEntry,
  type LoadedBlock,
  type PlacedSound,
  type SoundMoment,
  type StoryboardFormat,
  type Storyboard,
  type StudioEvent,
  type TokenUsage,
} from "@studio/shared";
import { addUsage, ANSWERS_WITHOUT_ESCALATION, canCallModel, structuredCall, type ChatTransport, type Escalation } from "./structured";

/**
 * What a blocks step hands back to `processClaudeJob`, in the shape of an agent turn. `costUsd` is what the agent
 * turns cost (the structured calls are counted by the proxy), `escalation` is set when the escalation model took over.
 */
/** `skipped` : l'étape n'avait rien à montrer (un essai qui serait la vidéo entière) ; le parcours passe à la suivante. */
export type BlocksStepResult = { ok: boolean; resultText: string | null; usage?: TokenUsage; costUsd?: number; escalation?: Escalation; skipped?: boolean };

/** Two escalations of the same step (a storyboard rewritten, then repaired after a check) add up. */
function mergeEscalation(a: Escalation | undefined, b: Escalation | undefined): Escalation | undefined {
  return !a ? b : !b ? a : { model: b.model, costUsd: a.costUsd + b.costUsd };
}

/** An agent turn in the workspace, for the scenes no block covers (`custom`). */
export type CustomSceneAgent = (prompt: string) => Promise<BlocksStepResult>;

export type BlocksContext = {
  workspaceDir: string;
  slug: string;
  step: GenerationStep;
  format: StoryboardFormat;
  /** Campaign name and context, shared by the créations of the project. */
  campaign: string;
  feedback?: string;
  /** What the brief and the variables are written from; without it, those steps cannot run. */
  creation?: { type: CreationType; kind: CreationKind; brief: Record<string, unknown> };
  /**
   * Model of the structured calls (brief, variables, storyboard, a build comment), from the owner's settings: an
   * OpenRouter id on OpenCode, a Claude model on Claude Code.
   */
  model: string | null;
  /** The stronger model a call falls back to after two refused answers or two failed checks. */
  escalationModel?: string | null;
  /** A model with vision that reads the contact sheet after the build; null: no visual check. */
  visualModel?: string | null;
  /** The job's proxy token: the voice and the music, and on OpenCode the structured calls, billed to the job. */
  openrouter: { baseUrl: string; token: string } | null;
  /** Claude Code answers the structured calls instead of OpenRouter (`claude-chat.ts`). */
  chat?: ChatTransport | null;
  /** Environment of the workspace scripts (`audio.mjs`, the HyperFrames CLI). */
  env: Record<string, string>;
  timeoutMs: number;
  onEvent: (event: StudioEvent) => Promise<void> | void;
  fetchImpl?: typeof fetch;
  /** Writes a custom scene; without it, a storyboard with a custom scene cannot be built. */
  customScene?: CustomSceneAgent;
  /**
   * A realistic création's keyframes and shots: the scenes to generate again (all when absent), the pass, whether
   * the user accepted to go over the budget (euros), and whether the supplied images may be sent to fal.
   */
  shots?: { only?: string[]; pass?: ShotPass; confirmBudget?: boolean; budgetEur?: number; references?: boolean };
};

/** Answers the model may give before one passes the schema and the block rules, without escalation. */
export const STORYBOARD_ATTEMPTS = ANSWERS_WITHOUT_ESCALATION;

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export { loadBlocks };

/**
 * Files the model may point at: everything under `assets/` but the audio and the shots the studio writes itself.
 * The videos only for a realistic création, the one with a video block.
 */
export async function availableAssets(videoDir: string, { videos = false }: { videos?: boolean } = {}): Promise<string[]> {
  const found: string[] = [];
  async function walk(relative: string) {
    for (const entry of await readdir(join(videoDir, relative), { withFileTypes: true }).catch(() => [])) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (path !== "assets/audio" && path !== "assets/shots") await walk(path);
      } else if (IMAGE_EXTENSIONS.test(entry.name) || (videos && VIDEO_EXTENSIONS.test(entry.name))) found.push(path);
    }
  }
  await walk("assets");
  return found.sort();
}

const execFileAsync = promisify(execFile);

/** Assets of the library offered to the storyboard: the images a block can show. */
export const LIBRARY_SUGGESTIONS = 30;
const LIBRARY_IMAGE_FORMATS = "svg,png,webp";
/** Searches made from one brief, and the results each one may offer. */
const LIBRARY_QUERIES = 12;
const LIBRARY_PER_QUERY = 8;

/**
 * What a brief asks to show, one search each: its lines, without the front matter, the headings, the short labels
 * and the assumptions. A whole brief in one search matches everything a little (« clé », « train »); a line matches
 * what it is about (a laptop and a phone, two colleagues).
 */
export function libraryQueries(text: string): string[] {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "").split(/^## Hypothèses$/m)[0];
  const lines = body
    .split("\n")
    .map((line) => line.replace(/^[\s#>*•\d.-]+/, "").trim())
    .filter((line) => line.split(/\s+/).length >= 3);
  return [...new Set(lines)].slice(0, LIBRARY_QUERIES);
}

/** `node scripts/library.mjs …` in the workspace, the agents' own command; its JSON answer. */
async function libraryCommand(ctx: Pick<BlocksContext, "workspaceDir" | "env">, args: string[]): Promise<unknown> {
  const { stdout } = await execFileAsync("node", ["scripts/library.mjs", ...args, "--json"], {
    cwd: ctx.workspaceDir,
    env: ctx.env,
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

/**
 * The library's images closest to the brief (and to the comment of a revision), found by the same deterministic
 * search the agents run, plus those the current storyboard already uses. None when the workspace has no library.
 */
export async function librarySuggestions(ctx: BlocksContext, query: string, current?: Storyboard | null): Promise<LibraryEntry[]> {
  if (!(await exists(join(ctx.workspaceDir, "scripts", "library.mjs")))) return [];
  const used = [...new Set([...(current?.scenes ?? []), ...(current?.overlays ?? [])].flatMap((item) => Object.values(item.props)).filter(isLibraryRef))].map((ref) =>
    ref.slice(LIBRARY_REF_PREFIX.length),
  );
  try {
    const results: LibraryEntry[][] = [];
    for (const line of libraryQueries(query)) {
      results.push((await libraryCommand(ctx, ["search", line, "--format", LIBRARY_IMAGE_FORMATS, "--limit", String(LIBRARY_PER_QUERY)])) as LibraryEntry[]);
    }
    const kept = used.length ? ((await libraryCommand(ctx, ["get", ...used])) as LibraryEntry[]) : [];
    // In turn, each search's best first: every line of the brief gets its say before any gets its eighth.
    const offered = new Map(kept.map((entry) => [entry.id, entry]));
    for (let rank = 0; rank < LIBRARY_PER_QUERY && offered.size < kept.length + LIBRARY_SUGGESTIONS; rank++) {
      for (const found of results) {
        const entry = found[rank];
        if (entry && !offered.has(entry.id) && offered.size < kept.length + LIBRARY_SUGGESTIONS) offered.set(entry.id, entry);
      }
    }
    return [...offered.values()];
  } catch (error) {
    await ctx.onEvent({ kind: "log", level: "error", text: `Bibliothèque d'assets indisponible : ${error instanceof Error ? error.message : String(error)}` });
    return [];
  }
}

/** How the storyboard sees an asset of the library: its reference, what it shows and when to use it. */
function libraryLine(entry: LibraryEntry): string {
  const size = entry.dimensions ? `, ${entry.dimensions.width}×${entry.dimensions.height} px au plus` : "";
  const avoid = entry.avoidFor ? ` Éviter : ${entry.avoidFor}` : "";
  return `- ${LIBRARY_REF_PREFIX}${entry.id} — ${entry.title} (${entry.kind}, ${entry.format}${size}). ${entry.useWhen}${avoid}`;
}

/**
 * Copies the library's assets a storyboard points at into `assets/library/` (`library.mjs add`, which credits them)
 * and rewrites their props to the copied file. An id the library does not have is an error of the storyboard.
 */
async function resolveLibraryRefs(
  ctx: BlocksContext,
  storyboard: Storyboard,
  manifests: readonly BlockManifest[],
): Promise<{ storyboard: Storyboard; errors: string[]; changed: boolean }> {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const files = new Map<string, string>();
  const errors: string[] = [];
  let changed = false;
  const resolveProps = async (props: Record<string, string>, block: string, where: string) => {
    const out = { ...props };
    for (const [key, prop] of Object.entries(byId.get(block)?.props ?? {})) {
      const value = props[key];
      if (prop.type !== "image" || !value || !isLibraryRef(value)) continue;
      const id = value.slice(LIBRARY_REF_PREFIX.length);
      if (!files.has(id)) {
        try {
          files.set(id, ((await libraryCommand(ctx, ["add", id, `videos/${ctx.slug}`])) as { file: string }).file);
        } catch (error) {
          const stderr = (error as { stderr?: string }).stderr?.trim();
          errors.push(`${where} : ${value} ne peut pas être ajouté (${stderr || (error instanceof Error ? error.message : String(error))}).`);
          continue;
        }
      }
      out[key] = files.get(id)!;
      changed = true;
    }
    return out;
  };
  const scenes = [];
  for (const scene of storyboard.scenes) scenes.push({ ...scene, props: await resolveProps(scene.props, scene.block, `scène ${scene.id}`) });
  const overlays = [];
  for (const overlay of storyboard.overlays) overlays.push({ ...overlay, props: await resolveProps(overlay.props, overlay.block, `calque ${overlay.id}`) });
  if (files.size) await ctx.onEvent({ kind: "log", level: "info", text: `Bibliothèque : ${[...files.keys()].join(", ")} ajouté(s) dans assets/library/.` });
  return { storyboard: { ...storyboard, scenes, overlays }, errors, changed };
}

/** A sound of the library, with what places it (`sound` of the catalog entry). */
type LibrarySound = LibraryEntry & { sound: { duration: number; syncAt: number; underVoiceoverDb: number; fitsSeconds?: [number, number] } };

/** Among the sounds a moment allows, the one whose length fits the action; the first one when the action has none. */
function chooseSound(candidates: readonly LibrarySound[], span: number | null): LibrarySound | undefined {
  if (span === null || candidates.length < 2) return candidates[0];
  const middle = (sound: LibrarySound) => (sound.sound.fitsSeconds ? (sound.sound.fitsSeconds[0] + sound.sound.fitsSeconds[1]) / 2 : sound.sound.duration);
  const fitting = candidates.find((sound) => sound.sound.fitsSeconds && sound.sound.fitsSeconds[0] <= span && span <= sound.sound.fitsSeconds[1]);
  return fitting ?? [...candidates].sort((a, b) => Math.abs(middle(a) - span) - Math.abs(middle(b) - span))[0];
}

/**
 * The sounds of the blocks' moments, copied into the video by `library.mjs add` (credited) and placed so their sync
 * point meets the moment: start = moment − sync.at. Under a voice over, each comes down by its own
 * `underVoiceoverDb`. Without a library (or a sound it lacks), the video is built silent there.
 */
export async function placeSounds(ctx: BlocksContext, moments: readonly SoundMoment[]): Promise<PlacedSound[]> {
  if (moments.length === 0 || !(await exists(join(ctx.workspaceDir, "scripts", "library.mjs")))) return [];
  let known: Map<string, LibrarySound>;
  try {
    const ids = [...new Set(moments.flatMap((moment) => moment.sounds))];
    const entries = (await libraryCommand(ctx, ["get", ...ids])) as LibraryEntry[];
    known = new Map(entries.filter((entry): entry is LibrarySound => Boolean(entry.sound)).map((entry) => [entry.id, entry]));
  } catch (error) {
    await ctx.onEvent({ kind: "log", level: "error", text: `Bruitages indisponibles : ${error instanceof Error ? error.message : String(error)}` });
    return [];
  }
  const files = new Map<string, string>();
  const placed: PlacedSound[] = [];
  for (const moment of moments) {
    const sound = chooseSound(moment.sounds.flatMap((id) => known.get(id) ?? []), moment.span);
    if (!sound) continue;
    if (!files.has(sound.id)) {
      try {
        files.set(sound.id, ((await libraryCommand(ctx, ["add", sound.id, `videos/${ctx.slug}`])) as { file: string }).file);
      } catch (error) {
        await ctx.onEvent({ kind: "log", level: "error", text: `Bruitage ${sound.id} non ajouté : ${error instanceof Error ? error.message : String(error)}` });
        continue;
      }
    }
    placed.push({
      id: sound.id,
      scene: moment.scene,
      path: files.get(sound.id)!,
      start: Math.round((moment.moment - sound.sound.syncAt) * 1000) / 1000,
      duration_s: sound.sound.duration,
      volume: moment.voice ? Math.round(10 ** (sound.sound.underVoiceoverDb / 20) * 1000) / 1000 : 1,
    });
  }
  return placed;
}

/** `audio_meta.json` records the sound effects the build placed, next to the voice and the music of the media step. */
async function recordSounds(dir: string, sounds: readonly PlacedSound[]): Promise<void> {
  const path = join(dir, "audio_meta.json");
  const meta = (await exists(path)) ? (JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>) : null;
  if (!meta && sounds.length === 0) return;
  await writeFile(path, `${JSON.stringify({ ...(meta ?? { voices: [] }), sfx: sounds }, null, 2)}\n`);
}

export function storyboardSystemPrompt(manifests: readonly BlockManifest[], format: StoryboardFormat): string {
  const rules = format.frames ? stillRules(format.frames) : format.realistic ? [...videoRules(format), ...realisticRules(manifests)] : videoRules(format);
  return [
    ...rules,
    "",
    "# Forme de la réponse",
    "",
    "Exactement ces champs, rien d'autre (les valeurs ne sont qu'un exemple) :",
    "",
    "```json",
    JSON.stringify(answerShape(format)),
    "```",
    "",
    `Cadre : ${format.width}×${format.height} px.`,
    "",
    "# Catalogue des blocs",
    "",
    blocksCatalog(manifests, format),
    ...(format.variables?.length ? ["", templateSection(format.variables)] : []),
  ].join("\n");
}

/**
 * An example of the whole answer: the JSON schema only reaches a model through `response_format: json_schema`, and
 * a model that refuses it (the `json_object` fallback) would otherwise guess the shape.
 */
export function answerShape(format: StoryboardFormat): Record<string, unknown> {
  const variables = format.variables?.length ? { variables: { text: format.variables[0].id } } : {};
  if (format.frames)
    return {
      version: 1,
      title: "Titre court",
      audio: { voice: false, music: null },
      scenes: [{ id: "s1", title: "Accroche", block: "hook-kinetic", duration: 1, props: { text: "…" }, voiceover: "", transition: "cut", ...variables }],
      overlays: [],
    };
  if (format.realistic)
    return {
      version: 1,
      title: "Titre court",
      style: "cinematic, 35mm film, shallow depth of field, warm morning light",
      audio: { voice: false, music: "warm acoustic, instrumental, 90 bpm" },
      scenes: [
        {
          id: "s1",
          title: "Tasse fumante",
          block: "video-fullframe",
          duration: 5,
          props: { caption: "…" },
          voiceover: "",
          transition: "cut",
          shot: { prompt: "Close-up of a ceramic coffee cup on a wooden table, steam rising", camera: "slow dolly-in", audio: false },
        },
        { id: "s2", title: "Fin", block: "cta-end", duration: 3, props: { headline: "…", action: "…" }, voiceover: "", transition: "fade" },
      ],
      overlays: [],
    };
  return {
    version: 1,
    title: "Titre court",
    audio: { voice: true, music: "warm lo-fi, instrumental, 90 bpm" },
    scenes: [
      { id: "s1", title: "Accroche", block: "hook-kinetic", duration: 2.5, props: { text: "…", highlight: "…" }, voiceover: "…", transition: "cut", ...variables },
      { id: "s2", title: "Fin", block: "cta-end", duration: 3, props: { headline: "…", action: "…" }, voiceover: "…", transition: "fade" },
    ],
    overlays: [{ id: "o1", block: "captions-karaoke", from: "s1", to: "s2", props: {} }],
  };
}

const LIBRARY_RULE =
  "- Les assets `library:<id>` de cette liste (personnages, objets, icônes, drapeaux, illustrations) s'écrivent tels quels dans une prop image : préfère-les à un dessin quand ils montrent l'idée, et suis leur « Éviter ».";

/** A carousel (`frames` slides) or an image (1): one block per slide, no time, no sound. */
function stillRules(frames: number): string[] {
  const image = frames === 1;
  return [
    image
      ? "Tu es le directeur artistique d'un studio de contenus pour les réseaux sociaux. Tu composes une image fixe en choisissant un bloc dans un catalogue et en remplissant ses props."
      : `Tu es le directeur artistique d'un studio de contenus pour les réseaux sociaux. Tu écris un carrousel de ${frames} slides en choisissant un bloc par slide dans un catalogue et en remplissant leurs props.`,
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Règles :",
    image
      ? "- Exactement une scène : l'image. Choisis le bloc qui porte le message le plus fort."
      : `- Exactement ${frames} scènes, une par slide, dans l'ordre. La première accroche (hook-kinetic ou title-subtitle), la dernière appelle à l'action (cta-end), une idée par slide entre les deux.`,
    "- Varie les blocs : pas deux fois de suite le même bloc, sauf raison claire.",
    "- Respecte la longueur maximale de chaque texte : un texte trop long est refusé. Écris court, concret, en français naturel, sans emoji.",
    "- Une image ne peut venir que de la liste des fichiers disponibles. Sans fichier adapté, n'utilise pas de bloc d'image.",
    LIBRARY_RULE,
    "- Garde une identité visuelle commune : mêmes couleurs d'accent et de texte d'une slide à l'autre, sauf raison claire. Les couleurs s'écrivent #RRGGBB.",
    "- Pas de son ni de mouvement : `duration` vaut 1, `transition` vaut cut, `voiceover` est vide, `audio` vaut { \"voice\": false, \"music\": null } et `overlays` est une liste vide.",
    "- Les ids de scène vont de s1 à sN dans l'ordre.",
  ];
}

function videoRules(format: StoryboardFormat): string[] {
  return [
    "Tu es le réalisateur d'un studio de vidéos courtes (publicités, TikTok, Reels). Tu écris le storyboard d'une vidéo en choisissant des blocs dans un catalogue et en remplissant leurs props.",
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Règles :",
    "- Une idée par scène. Une vidéo courte commence par une accroche (hook-kinetic) et finit par un appel à l'action (cta-end).",
    "- Varie les blocs : pas deux fois de suite le même bloc, sauf raison claire.",
    "- Respecte la longueur maximale de chaque texte : un texte trop long est refusé. Écris court, concret, en français naturel, sans emoji.",
    "- La durée d'une scène suit son texte : environ 2,5 mots lus par seconde, sans sortir des bornes du bloc.",
    format.durationSeconds ? `- La somme des durées vise ${format.durationSeconds} s.` : "- Garde la vidéo sous 45 s.",
    "- Une image ne peut venir que de la liste des fichiers disponibles. Sans fichier adapté, n'utilise pas de bloc d'image.",
    LIBRARY_RULE,
    "- Garde une identité visuelle commune : mêmes couleurs d'accent et de texte d'une scène à l'autre, sauf raison claire. Les couleurs s'écrivent #RRGGBB.",
    "- Voix off : si `audio.voice` vaut true, chaque scène a une phrase parlée (`voiceover`) qui complète l'écran au lieu de le répéter mot pour mot ; sinon tous les `voiceover` sont vides.",
    "- `audio.music` est une description en anglais de la musique (ambiance, tempo, instrumental, sans voix), ou null. Une vidéo sans voix off peut avoir une musique.",
    "- `overlays` pose des calques par-dessus les scènes, de la scène `from` à la scène `to` (ids o1, o2…) : des sous-titres sur toute la vidéo quand il y a une voix off, un bandeau nom-fonction sur une scène. Liste vide si rien ne s'y prête.",
    `- Le bloc \`${CUSTOM_BLOCK}\` est une scène sur mesure, écrite à part par un agent : seulement quand aucun bloc ne convient.`,
    "- Les ids de scène vont de s1 à sN dans l'ordre. `transition` vaut cut, fade ou slide-up ; la première scène est en cut.",
  ];
}

/** What a realistic création adds: generated shots, paid by the second, and what they may not show. */
function realisticRules(manifests: readonly BlockManifest[]): string[] {
  const blocks = manifests.filter((manifest) => manifest.kind === "scene" && videoProp(manifest)).map((manifest) => manifest.id);
  return [
    "",
    "Vidéo réaliste :",
    `- Les plans filmés sont générés par un modèle vidéo, payés à la seconde : ne génère que les plans qui ont besoin de réalisme (le produit en situation, un geste, un lieu), ${MAX_SHOTS_TEXT}. Le titre, les chiffres et l'appel à l'action passent par des blocs graphiques.`,
    `- Un plan généré est une scène au bloc ${blocks.join(" ou ")} avec \`shot\` : \`prompt\` en anglais (sujet, action, lieu, lumière, en 1 à 3 phrases concrètes), \`camera\` en anglais (« slow dolly-in », « static », « handheld pan left »), \`audio\` à true seulement si le son du plan compte (vagues, café qui coule). Ne remplis pas \`props.src\` : le studio y met le plan.`,
    "- `style` (anglais) décrit l'image commune à tous les plans (pellicule, optique, lumière, palette) : il est ajouté à chaque prompt.",
    "- Un plan généré dure 3 à 8 s : ce que dure son action.",
    "- `shot.reference` : seulement une image de la liste des fichiers disponibles qui montre le produit à reproduire ; sinon omets-le.",
    "- Une vidéo fournie (assets/….mp4) se montre aussi avec ce bloc, sans `shot`, `props.src` vers le fichier.",
    "- Jamais de personne réelle nommée (célébrité, personnalité, client), de marque, de logo ou de personnage dont la campagne n'a pas les droits, ni le visage d'une photo fournie : décris des personnes anonymes.",
  ];
}

const MAX_SHOTS_TEXT = "3 ou 4 en général";

function templateSection(variables: NonNullable<StoryboardFormat["variables"]>): string {
  return [
    "# Variables du template",
    "",
    "Cette vidéo est un template : elle sera déclinée en changeant ces variables. Montre chacune par au moins une prop texte ou image d'une scène de blocs, indiquée dans `scenes[].variables` (`{\"prop\": \"id\"}`) ; la prop prend la valeur par défaut de la variable. Choisis pour chacune un bloc dont la prop tient sa longueur.",
    "",
    ...variables.map((variable) => {
      const max = variable.type === "string" && variable.maxLength ? `, ${variable.maxLength} caractères max` : "";
      return `- ${variable.id} (${variable.type}${max}) : ${variable.label} — défaut ${JSON.stringify(variable.default)}`;
    }),
  ].join("\n");
}

export function storyboardUserPrompt({
  campaign,
  brief,
  assets,
  library = [],
  current,
  feedback,
}: {
  campaign: string;
  brief: string;
  assets: readonly string[];
  /** The library's assets found for this brief (`librarySuggestions`). */
  library?: readonly LibraryEntry[];
  current?: Storyboard | null;
  feedback?: string;
}): string {
  const parts = [
    "## Campagne",
    "",
    campaign.trim() || "(pas de contexte de campagne)",
    "",
    "## Brief validé",
    "",
    brief.trim(),
    "",
    "## Fichiers disponibles",
    "",
    assets.length || library.length ? [...assets.map((asset) => `- ${asset}`), ...library.map(libraryLine)].join("\n") : "(aucun)",
  ];
  if (current && feedback) {
    parts.push(
      "",
      "## Storyboard actuel",
      "",
      "```json",
      JSON.stringify(current, null, 2),
      "```",
      "",
      "## Demande de l'utilisateur",
      "",
      feedback.trim(),
      "",
      "Applique cette demande au storyboard actuel et renvoie le storyboard complet. Ne change rien d'autre que ce qu'elle touche.",
    );
  } else {
    parts.push("", "Écris le storyboard de cette vidéo.");
  }
  return parts.join("\n");
}

/**
 * Asks the model for STORYBOARD.json until it passes the schema and the block rules; after two refusals the
 * escalation model takes over (`structuredCall`).
 */
export async function writeStoryboard(
  ctx: BlocksContext,
  input: { manifests: readonly BlockManifest[]; brief: string; assets: readonly string[]; library?: readonly LibraryEntry[]; current?: Storyboard | null; model?: string },
): Promise<{ storyboard: Storyboard | null; warnings: string[]; errors: string[]; usage?: TokenUsage; costUsd: number; escalation?: Escalation }> {
  const outcome = await structuredCall(ctx, {
    label: "Storyboard",
    name: "storyboard",
    schema: storyboardJsonSchema(input.manifests, { realistic: ctx.format.realistic }),
    model: input.model ?? ctx.model!,
    escalationModel: ctx.escalationModel,
    messages: [
      { role: "system", content: storyboardSystemPrompt(input.manifests, ctx.format) },
      { role: "user", content: storyboardUserPrompt({ campaign: ctx.campaign, brief: input.brief, assets: input.assets, library: input.library, current: input.current, feedback: ctx.feedback }) },
    ],
    check: async (content) => {
      const parsed = parseStoryboard(content, input.manifests, ctx.format);
      // A library asset is offered as `library:<id>`: an id the search did not offer is refused like a missing file.
      const offered = [...input.assets, ...(input.library ?? []).map((entry) => `${LIBRARY_REF_PREFIX}${entry.id}`)];
      const errors = [...parsed.errors, ...(parsed.storyboard ? await missingImages(ctx, parsed.storyboard, input.manifests, offered) : [])];
      return { value: parsed.storyboard, errors, warnings: parsed.warnings };
    },
  });
  return { storyboard: outcome.value, warnings: outcome.warnings, errors: outcome.errors, usage: outcome.usage, costUsd: outcome.costUsd, escalation: outcome.escalation };
}

async function missingImages(ctx: BlocksContext, storyboard: Storyboard, manifests: readonly BlockManifest[], assets: readonly string[]): Promise<string[]> {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const errors: string[] = [];
  const missing = (scene: Storyboard["scenes"][number], value: string) => errors.push(`scène ${scene.id} : « ${value} » n'est pas dans les fichiers disponibles.`);
  for (const scene of storyboard.scenes) {
    for (const [key, prop] of Object.entries(byId.get(scene.block)?.props ?? {})) {
      const value = scene.props[key];
      // A generated shot's file does not exist yet: the shots step writes it.
      if (!value || (scene.shot && value === shotVideoPath(scene.id))) continue;
      if ((prop.type === "image" || prop.type === "video") && !assets.includes(value)) missing(scene, value);
    }
    if (scene.shot?.reference && !assets.includes(scene.shot.reference)) missing(scene, scene.shot.reference);
  }
  return errors;
}

function videoDir(ctx: BlocksContext): string {
  return join(ctx.workspaceDir, "videos", ctx.slug);
}

async function readStoryboard(ctx: BlocksContext, manifests: readonly BlockManifest[]): Promise<{ storyboard: Storyboard | null; errors: string[]; warnings: string[] }> {
  const path = join(videoDir(ctx), "STORYBOARD.json");
  if (!(await exists(path))) return { storyboard: null, errors: ["STORYBOARD.json absent : relance l'étape storyboard."], warnings: [] };
  return parseStoryboard(await readFile(path, "utf8"), manifests, ctx.format);
}

async function saveStoryboard(ctx: BlocksContext, storyboard: Storyboard, manifests: readonly BlockManifest[], warnings: readonly string[]) {
  const dir = videoDir(ctx);
  await writeFile(join(dir, "STORYBOARD.json"), `${JSON.stringify(storyboard, null, 2)}\n`);
  if (!ctx.format.frames) await writeFile(join(dir, "SCRIPT.md"), renderScriptMd(storyboard));
  await writeFile(join(dir, "STORYBOARD.md"), renderStoryboardMd(storyboard, manifests, warnings));
  await writeFile(join(dir, "storyboard.html"), renderStoryboardHtml(storyboard, manifests));
}

/** Runs a workspace command and streams its output as log events; resolves with its exit code and output tail. */
export function runCommand(
  ctx: Pick<BlocksContext, "workspaceDir" | "env" | "onEvent">,
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd: ctx.workspaceDir, env: ctx.env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let pending = "";
    const onData = (chunk: Buffer) => {
      const text = chunk.toString();
      output = (output + text).slice(-20_000);
      pending += text;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) void ctx.onEvent({ kind: "log", level: "info", text: line });
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ code: null, output: `${output}\n${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (pending.trim()) void ctx.onEvent({ kind: "log", level: "info", text: pending });
      resolvePromise({ code, output });
    });
  });
}

/** `hyperframes@X.Y.Z` pinned by the workspace scripts, so the snapshot runs the same CLI as `check`. */
export async function pinnedHyperframes(workspaceDir: string): Promise<string> {
  const pkg = JSON.parse(await readFile(join(workspaceDir, "package.json"), "utf8")) as { scripts?: Record<string, string> };
  return /hyperframes@[0-9][0-9A-Za-z.-]*/.exec(pkg.scripts?.check ?? "")?.[0] ?? "hyperframes";
}

const tail = (text: string, size = 3000) => (text.length > size ? `…${text.slice(-size)}` : text);

async function storyboardStep(
  ctx: BlocksContext,
  manifests: BlockManifest[],
  current: Storyboard | null,
  { escalated = false }: { escalated?: boolean } = {},
): Promise<BlocksStepResult> {
  const missing = needsModel(ctx);
  if (missing) return missing;
  const dir = videoDir(ctx);
  const briefPath = join(dir, "BRIEF.md");
  if (!(await exists(briefPath))) return { ok: false, resultText: "BRIEF.md absent : relance l'étape brief." };
  const brief = await readFile(briefPath, "utf8");
  const result = await writeStoryboard(ctx, {
    manifests,
    brief,
    assets: await availableAssets(dir, { videos: ctx.format.realistic }),
    library: await librarySuggestions(ctx, [brief, ctx.feedback ?? ""].join("\n"), current),
    current,
  });
  // Called as the escalation itself (a build repaired by the escalation model), the whole call is the escalation.
  const escalation = escalated ? { model: ctx.model!, costUsd: result.costUsd } : result.escalation;
  if (!result.storyboard) return { ok: false, resultText: `Storyboard refusé :\n- ${result.errors.join("\n- ")}`, usage: result.usage, escalation };
  await saveStoryboard(ctx, result.storyboard, manifests, result.warnings);
  const { storyboard } = result;
  const total = storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const lines = storyboard.scenes.map((scene, index) => `${index + 1}. ${scene.title} (${scene.block}, ${scene.duration} s)`);
  return {
    ok: true,
    resultText: [`${storyboard.scenes.length} scènes, environ ${total.toFixed(1)} s.`, ...lines, ...result.warnings].join("\n"),
    usage: result.usage,
    escalation,
  };
}

async function mediaStep(ctx: BlocksContext, manifests: BlockManifest[]): Promise<BlocksStepResult> {
  const { storyboard, errors } = await readStoryboard(ctx, manifests);
  if (!storyboard) return { ok: false, resultText: errors.join("\n") };
  const { voice, music } = storyboard.audio;
  if (!voice && !music) return { ok: true, resultText: "Ni voix off ni musique : aucun média à produire." };
  const args = ["scripts/audio.mjs", `videos/${ctx.slug}`];
  if (music) args.push("--music", music);
  // Without a voice, nothing stretches the scenes: the music lasts as long as the storyboard.
  if (!voice) args.push("--steps", "music,meta", "--duration", String(storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0)));
  const run = await runCommand(ctx, "node", args, ctx.timeoutMs);
  if (run.code !== 0) return { ok: false, resultText: `scripts/audio.mjs a échoué (code ${run.code}) :\n${tail(run.output)}` };
  return { ok: true, resultText: voice ? `Voix off${music ? " et musique" : ""} en place (audio_meta.json).` : "Musique en place (audio_meta.json)." };
}

/** What an agent needs to write one custom scene, every rule in the prompt: it does not read the skills. */
export function customScenePrompt({
  slug,
  sceneId,
  description,
  duration,
  width,
  height,
  safeBottom,
  colors,
}: {
  slug: string;
  sceneId: string;
  description: string;
  duration: number;
  width: number;
  height: number;
  safeBottom: number;
  colors: readonly string[];
}): string {
  const id = sceneCompositionId(sceneId);
  const path = `videos/${slug}/${customScenePath(sceneId)}`;
  return [
    `Tu écris une seule scène d'une vidéo HyperFrames assemblée par le studio : le fichier \`${path}\`. Tu peux aussi ajouter ce qu'elle utilise dans \`videos/${slug}/assets/library/\` (assets de la bibliothèque) et \`videos/${slug}/compositions/components/\` (composants du registre). Ne modifie aucun autre fichier : le reste de la vidéo est généré.`,
    "",
    "## La scène",
    "",
    description.trim(),
    "",
    `Durée : ${duration} s · Cadre : ${width}×${height} px${colors.length ? ` · Couleurs du reste de la vidéo : ${colors.join(", ")}` : ""}.`,
    "",
    "## Bibliothèque d'assets",
    "",
    "Le workspace livre des assets libres, sans réseau : personnages, objets, icônes, drapeaux, appareils (téléphone, laptop, tablette), illustrations. Ils rendent mieux qu'un dessin en HTML.",
    `- Avant de dessiner un objet, un appareil, un personnage, une icône ou un drapeau, cherche-le, en français puis en anglais : \`node scripts/library.mjs search "<mots>" [--kind <type>]\`. Si rien ne convient, cherche dans le registre (\`/hyperframes-registry\`). Dessine-le seulement après ces deux recherches vides.`,
    `- Pour l'utiliser : \`node scripts/library.mjs add <id> videos/${slug}\` (\`--color #RRGGBB\` pour teindre une icône d'une seule couleur), puis le chemin affiché dans un \`<img>\`. Ne copie jamais un fichier de \`library/\` à la main : \`add\` tient les crédits. N'affiche pas une image bitmap plus grande que la taille indiquée par la recherche.`,
    `- Un appareil (téléphone, ordinateur, tablette) : cherche d'abord un composant qui le dessine écran compris (\`node scripts/library.mjs search "<appareil>" --kind component\`). Un appareil que tu dessines montre toujours quelque chose à l'écran (l'interface décrite, une vidéo, une carte) : jamais un écran vide ou noir.`,
    "",
    "## Format du fichier",
    "",
    "- Un `<template>` qui contient un `<style>`, la racine puis un `<script>` : rien hors du template n'est lu.",
    `- La racine : \`<div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">\`, stylée par \`#root\` (position: absolute; inset: 0; overflow: hidden; un fond opaque), jamais par une classe.`,
    `- Les enfants sont stylés par des classes simples et leurs ids préfixés : \`id="${id}-titre"\`.`,
    "- Chaque élément visible que l'on voudra modifier (titre, texte, forme, image) est un élément à part, nommé en français par `data-label=\"…\"` (jamais `data-layer`). Les textes sont du texte simple, les images des `<img>` venant de `assets/`.",
    `- Une seule timeline GSAP en pause (gsap est déjà chargé) : \`const tl = gsap.timeline({ paused: true });\` … \`window.__timelines["${id}"] = tl;\`. L'animation occupe les ${duration} s.`,
    "- Logique déterministe : pas de Date.now(), de Math.random(), de réseau, de police ou d'image externe.",
    "- Jamais deux `fromTo` sur la même cible : pour un second mouvement, anime un élément parent.",
    "- Le texte reste lisible sur son fond (contraste 3:1 au moins pour le gros texte, 4,5:1 sinon) ; jamais de texte écrit dans sa propre couleur d'accent.",
    "- Un texte animé dans un masque `overflow: hidden` a `padding-bottom: 0.08em` et `line-height` d'au moins 1.08.",
    ...(safeBottom ? [`- Les ${safeBottom} px du bas du cadre sont réservés aux sous-titres : aucun texte dedans (un fond ou une image peut y aller).`] : []),
    "",
    "## Vérifier",
    "",
    `Lance \`npm run check -- videos/${slug}\` et corrige ta scène jusqu'à 0 erreur sur ${customScenePath(sceneId)}. Les autres scènes ne te concernent pas.`,
    "Réponds en une phrase : ce que montre la scène.",
  ].join("\n");
}

/**
 * Writes the custom scenes whose description, slot or frame changed since their last build (the agent's turn is
 * the slow part): `.media/custom/<id>.sha` remembers what each file was written for.
 */
async function buildCustomScenes(
  ctx: BlocksContext,
  storyboard: Storyboard,
  { slots, safeBottoms }: Pick<AssembledVideo, "slots" | "safeBottoms">,
): Promise<BlocksStepResult> {
  const dir = videoDir(ctx);
  const colors = [...new Set(storyboard.scenes.flatMap((scene) => Object.values(scene.props).filter((value) => /^#[0-9a-fA-F]{6}$/.test(value))))];
  let usage: TokenUsage | undefined;
  let costUsd: number | undefined;
  const written: string[] = [];
  for (const scene of storyboard.scenes.filter((candidate) => candidate.block === CUSTOM_BLOCK)) {
    const duration = slots[scene.id] ?? scene.duration;
    const input = {
      slug: ctx.slug,
      sceneId: scene.id,
      description: scene.props.description ?? "",
      duration,
      width: ctx.format.width,
      height: ctx.format.height,
      safeBottom: safeBottoms[scene.id] ?? 0,
      colors,
    };
    const sha = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const file = join(dir, customScenePath(scene.id));
    const shaFile = join(dir, ".media", "custom", `${scene.id}.sha`);
    if ((await exists(file)) && (await readFile(shaFile, "utf8").catch(() => "")) === sha) continue;
    if (!ctx.customScene) return { ok: false, resultText: `La scène ${scene.id} est sur mesure, mais aucun agent n'est disponible pour l'écrire.` };
    await ctx.onEvent({ kind: "log", level: "info", text: `Scène sur mesure ${scene.id} : un agent l'écrit.` });
    await mkdir(dirname(file), { recursive: true });
    const turn = await ctx.customScene(customScenePrompt(input));
    usage = addUsage(usage, turn.usage);
    if (turn.costUsd !== undefined) costUsd = (costUsd ?? 0) + turn.costUsd;
    const html = await readFile(file, "utf8").catch(() => "");
    if (!turn.ok || !html.includes(`data-composition-id="${sceneCompositionId(scene.id)}"`))
      return { ok: false, resultText: `La scène sur mesure ${scene.id} n'a pas été écrite dans ${customScenePath(scene.id)}.\n${turn.resultText ?? ""}`.trim(), usage, costUsd };
    await mkdir(dirname(shaFile), { recursive: true });
    await writeFile(shaFile, sha);
    written.push(scene.id);
  }
  return { ok: true, resultText: written.length ? `Scènes sur mesure écrites : ${written.join(", ")}.` : null, usage, costUsd };
}

/** A round of the build: STORYBOARD.json assembled, its custom scenes written and `check` run on the result. */
type BuildRound = BlocksStepResult & { assembled?: AssembledVideo; storyboard?: Storyboard; checkOutput?: string };

/** The assembled composition into the video folder; the scenes are regenerated, a removed one must not linger. */
async function writeAssembled(dir: string, assembled: Pick<AssembledVideo, "indexHtml" | "files">): Promise<void> {
  await rm(join(dir, "compositions", "scenes"), { recursive: true, force: true });
  await writeFile(join(dir, "index.html"), assembled.indexHtml);
  for (const [path, html] of Object.entries(assembled.files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), html);
  }
}

/** Where the storyboard's frames go: one image per scene, shown by `storyboard.html`. */
export const PLANCHE_DIR = "planche";

/**
 * Stands in for a custom scene the build has not written yet, in the storyboard's frames: its description on a plain
 * background. The build writes the real scene over it (no `.sha` marks it as written).
 */
export function customScenePlaceholder(sceneId: string, description: string, width: number, height: number): string {
  const id = sceneCompositionId(sceneId);
  const text = description.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
  return [
    "<template>",
    "  <style>",
    "    #root { position: absolute; inset: 0; overflow: hidden; background: #ece9e3; font-family: system-ui, sans-serif; }",
    "    .ph-box { position: absolute; inset: 8%; display: flex; flex-direction: column; justify-content: center; gap: 32px; border: 6px dashed #b9b2a6; border-radius: 40px; padding: 8%; color: #4a463f; }",
    "    .ph-kicker { font-size: 44px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #8a857c; }",
    "    .ph-text { font-size: 40px; line-height: 1.35; }",
    "  </style>",
    `  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">`,
    `    <div id="${id}-box" class="ph-box" data-label="Scène sur mesure">`,
    `      <p id="${id}-kicker" class="ph-kicker">Scène sur mesure, écrite au build</p>`,
    `      <p id="${id}-text" class="ph-text">${text}</p>`,
    "    </div>",
    "  </div>",
    "  <script>",
    "    window.__timelines = window.__timelines || {};",
    `    window.__timelines["${id}"] = gsap.timeline({ paused: true });`,
    "  </script>",
    "</template>",
    "",
  ].join("\n");
}

/**
 * The storyboard's frames: the video assembled from STORYBOARD.json, without its sound (the voice does not exist yet),
 * captured at the middle of each scene into `planche/<scene>.png`, then shown by `storyboard.html`. A custom scene the
 * build has not written yet shows its description. A realistic video has no frames before its shots; a capture that
 * fails leaves the text planche.
 */
async function renderPlanche(ctx: BlocksContext, manifests: BlockManifest[], blocks: Map<string, LoadedBlock>): Promise<void> {
  if (ctx.format.realistic) return;
  const dir = videoDir(ctx);
  const read = await readStoryboard(ctx, manifests);
  if (!read.storyboard) return;
  const library = await resolveLibraryRefs(ctx, read.storyboard, manifests);
  if (library.errors.length) {
    await ctx.onEvent({ kind: "log", level: "error", text: `Planche sans images : ${library.errors.join(" ; ")}` });
    return;
  }
  if (library.changed) await saveStoryboard(ctx, library.storyboard, manifests, read.warnings);
  const { storyboard } = library;
  const { width, height, variables } = ctx.format;
  const assembled = ctx.format.frames
    ? assembleStills({ storyboard, blocks, width, height, variables })
    : assembleVideo({ storyboard, blocks, width, height, audio: null, sfx: [], variables });
  await writeAssembled(dir, assembled);
  for (const scene of storyboard.scenes.filter((candidate) => candidate.block === CUSTOM_BLOCK)) {
    const file = join(dir, customScenePath(scene.id));
    if (await exists(join(dir, ".media", "custom", `${scene.id}.sha`))) continue;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, customScenePlaceholder(scene.id, scene.props.description ?? "", width, height));
  }
  const snapshots = join(dir, "snapshots");
  await rm(snapshots, { recursive: true, force: true });
  if (!(await snapshot(ctx, assembled))) return;
  const planche = join(dir, PLANCHE_DIR);
  await rm(planche, { recursive: true, force: true });
  await mkdir(planche, { recursive: true });
  const shots = (await readdir(snapshots)).filter((name) => /^frame-\d+-at-.*\.png$/.test(name)).sort();
  const frames: Record<string, string> = {};
  for (const [index, timing] of assembled.timings.entries()) {
    const shot = shots.find((name) => Number(name.slice(6, name.indexOf("-at-"))) === index);
    if (!shot) continue;
    const data = await readFile(join(snapshots, shot));
    await writeFile(join(planche, `${timing.id}.png`), data);
    // Inside the page: the studio shows it in a sandboxed frame, whose requests carry no session cookie.
    frames[timing.id] = `data:image/png;base64,${data.toString("base64")}`;
  }
  // These captures were for the planche: the build takes its own.
  await rm(snapshots, { recursive: true, force: true });
  await writeFile(join(dir, "storyboard.html"), renderStoryboardHtml(storyboard, manifests, frames));
  await ctx.onEvent({ kind: "log", level: "info", text: `Planche du storyboard : ${Object.keys(frames).length} images.` });
}

/**
 * Assemble la composition du storyboard enregistré, puis la vérifie (`check`). `cut` n'assemble qu'une partie du
 * storyboard (l'essai) ; `check: false` saute la vérification.
 */
async function assembleAndCheck(
  ctx: BlocksContext,
  manifests: BlockManifest[],
  blocks: Map<string, LoadedBlock>,
  { cut, check: checked = true }: { cut?: (storyboard: Storyboard, audio: AudioMeta | null) => Storyboard; check?: boolean } = {},
): Promise<BuildRound> {
  const dir = videoDir(ctx);
  const read = await readStoryboard(ctx, manifests);
  if (!read.storyboard) return { ok: false, resultText: read.errors.join("\n") };
  // The library's assets are copied into the video and STORYBOARD.json points at the copies from then on.
  const library = await resolveLibraryRefs(ctx, read.storyboard, manifests);
  if (library.errors.length) return { ok: false, resultText: `Assets de la bibliothèque introuvables :\n- ${library.errors.join("\n- ")}` };
  if (library.changed) await saveStoryboard(ctx, library.storyboard, manifests, read.warnings);
  const metaPath = join(dir, "audio_meta.json");
  const audio = (await exists(metaPath)) ? (JSON.parse(await readFile(metaPath, "utf8")) as AudioMeta) : null;
  const storyboard = cut ? cut(library.storyboard, audio) : library.storyboard;
  const { width, height, variables } = ctx.format;
  // A still has no sound; a video gets the sounds of its blocks' moments.
  const sfx = ctx.format.frames ? [] : await placeSounds(ctx, soundCues({ storyboard, blocks, audio }));
  const assembled = ctx.format.frames
    ? assembleStills({ storyboard, blocks, width, height, variables })
    : assembleVideo({ storyboard, blocks, width, height, audio, sfx, variables });
  if (!ctx.format.frames) await recordSounds(dir, assembled.sfx);
  await writeAssembled(dir, assembled);
  await ctx.onEvent({ kind: "log", level: "info", text: `Composition assemblée : ${storyboard.scenes.length} scènes, ${assembled.duration} s.` });
  const custom = await buildCustomScenes(ctx, storyboard, assembled);
  if (!custom.ok) return custom;
  if (!checked) return { ...custom, assembled, storyboard };
  const check = await runCommand(ctx, "npm", ["run", "check", "--", `videos/${ctx.slug}`], ctx.timeoutMs);
  return { ...custom, assembled, storyboard, checkOutput: check.code === 0 ? undefined : tail(check.output) };
}

/** Snapshots at the middle of each scene, and the contact sheet the review shows; false when they failed. */
async function snapshot(ctx: BlocksContext, assembled: AssembledVideo): Promise<boolean> {
  const cli = await pinnedHyperframes(ctx.workspaceDir);
  const at = sceneMidpoints(assembled.timings).join(",");
  const run = await runCommand(ctx, "npx", ["--yes", cli, "snapshot", `videos/${ctx.slug}`, "--at", at], ctx.timeoutMs);
  if (run.code !== 0) await ctx.onEvent({ kind: "log", level: "error", text: `Snapshots impossibles (code ${run.code}) : la planche de relecture manque.` });
  return run.code === 0;
}

export function visualCheckSystemPrompt(): string {
  return [
    "Tu es directeur artistique dans un studio de contenus pour les réseaux sociaux. Tu relis la planche de contrôle d'une création assemblée à partir de blocs : une vignette par scène, dans l'ordre, prise au milieu de la scène.",
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Cherche seulement des défauts visibles, pas des questions de goût :",
    "- texte coupé, qui sort du cadre ou de son bloc ;",
    "- texte illisible : contraste trop faible avec son fond, texte trop petit ;",
    "- éléments qui se chevauchent alors qu'ils ne devraient pas ;",
    "- image déformée, vide ou sans rapport avec la scène ;",
    "- faute d'orthographe visible.",
    "",
    "Pour chaque défaut : `scene` (l'id de la scène), `problem` (une phrase), `severity` (high : la création n'est pas publiable ; medium : se voit ; low : détail) et `correction`.",
    "`correction` vaut { \"props\": { … } } avec de nouvelles valeurs pour des props existantes du bloc de la scène (un texte plus court, une autre couleur #RRGGBB qui contraste), ou null si changer des props ne suffit pas. Ne touche jamais une prop marquée « variable ».",
    "Pas de défaut : `issues` est une liste vide.",
  ].join("\n");
}

function visualCheckUserText(storyboard: Storyboard, manifests: readonly BlockManifest[]): string {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const scenes = storyboard.scenes.map((scene, index) => {
    const manifest = byId.get(scene.block);
    const props = Object.entries(manifest?.props ?? {}).map(([key, prop]) => {
      const max = prop.type === "text" && prop.maxLength ? `, ${prop.maxLength} car. max` : "";
      const bound = scene.variables[key] ? ", variable" : "";
      return `  - ${key} (${prop.type}${max}${bound}) = ${JSON.stringify(scene.props[key] ?? prop.default ?? "")}`;
    });
    return [`Vignette ${index + 1} : scène ${scene.id} « ${scene.title} », bloc ${scene.block}`, ...props].join("\n");
  });
  return ["## Scènes", "", ...scenes, "", "La planche suit."].join("\n");
}

/**
 * The contact sheet and the storyboard to a model with vision: the corrections it gives as props are applied (the
 * caller assembles again), the rest goes to `VISUAL_REVIEW.json` and into the step's summary for the review.
 */
async function visualCheck(
  ctx: BlocksContext,
  manifests: readonly BlockManifest[],
  storyboard: Storyboard,
): Promise<{ corrected: Storyboard | null; text: string | null; usage?: TokenUsage }> {
  const sheet = join(videoDir(ctx), "snapshots", "contact-sheet.jpg");
  if (!ctx.visualModel || !canCallModel(ctx) || !(await exists(sheet))) return { corrected: null, text: null };
  await ctx.onEvent({ kind: "log", level: "info", text: `Contrôle visuel de la planche par ${ctx.visualModel}.` });
  const image = `data:image/jpeg;base64,${(await readFile(sheet)).toString("base64")}`;
  // The build passed: a vision model that times out or a network error only skips the check.
  const outcome = await structuredCall(ctx, {
    label: "Contrôle visuel",
    name: "visual_review",
    schema: visualReviewJsonSchema(),
    model: ctx.visualModel,
    // The escalation model may not read images.
    escalationModel: null,
    messages: [
      { role: "system", content: visualCheckSystemPrompt() },
      {
        role: "user",
        content: [
          { type: "text", text: visualCheckUserText(storyboard, manifests) },
          { type: "image_url", image_url: { url: image } },
        ],
      },
    ],
    check: async (content) => {
      const parsed = parseJsonAnswer(content, visualReviewSchema);
      const unknown = (parsed.value?.issues ?? []).filter((issue) => !storyboard.scenes.some((scene) => scene.id === issue.scene)).map((issue) => issue.scene);
      return unknown.length ? { value: null, errors: [`scènes inconnues : ${unknown.join(", ")}`] } : parsed;
    },
  }).catch((error: unknown) => ({ value: null, errors: [error instanceof Error ? error.message : String(error)], usage: undefined }));
  if (!outcome.value) {
    await ctx.onEvent({ kind: "log", level: "error", text: `Contrôle visuel impossible : ${outcome.errors.join(" ; ")}` });
    return { corrected: null, text: null, usage: outcome.usage };
  }
  const { storyboard: corrected, issues } = applyVisualCorrections(storyboard, outcome.value.issues, manifests, ctx.format);
  await writeFile(join(videoDir(ctx), "VISUAL_REVIEW.json"), `${JSON.stringify({ model: ctx.visualModel, issues }, null, 2)}\n`);
  return { corrected, text: visualSummary(issues), usage: outcome.usage };
}

const SEVERITY: Record<ReviewedIssue["severity"], string> = { high: "bloquant", medium: "visible", low: "détail" };

function visualSummary(issues: readonly ReviewedIssue[]): string {
  if (issues.length === 0) return "Contrôle visuel : rien à signaler.";
  const applied = issues.filter((issue) => issue.status === "applied");
  const open = issues.filter((issue) => issue.status === "open");
  return [
    ...(applied.length ? [`Contrôle visuel, corrigé : ${applied.map((issue) => `${issue.scene} (${issue.problem})`).join(" ; ")}`] : []),
    ...(open.length ? ["Contrôle visuel, à regarder :", ...open.map((issue) => `- ${issue.scene}, ${SEVERITY[issue.severity]} : ${issue.problem}`)] : []),
  ].join("\n");
}

/** Check failures after which the storyboard is repaired: by the step's model, then by the escalation model. */
export const CHECK_REPAIRS = 2;

function repairRequest(checkOutput: string): string {
  return [
    "Le check HyperFrames refuse la vidéo assemblée à partir de ce storyboard :",
    "",
    "```",
    checkOutput.trim(),
    "```",
    "",
    "Corrige les props des scènes en cause (texte trop long pour sa place, contraste insuffisant entre le texte et son fond, image qui ne convient pas) et ne change rien d'autre, ni la voix off ni les durées.",
  ].join("\n");
}

/**
 * Assembles and checks; a failed check sends its output to the model, which corrects the props, then the build runs
 * again. The second failure goes to the escalation model; the third one fails the step.
 */
async function buildStep(ctx: BlocksContext, manifests: BlockManifest[], blocks: Map<string, LoadedBlock>): Promise<BlocksStepResult> {
  let usage: TokenUsage | undefined;
  let costUsd: number | undefined;
  let escalation: Escalation | undefined;
  const notes: string[] = [];
  // The visual check runs once, on the first build that passes; `previous` is the storyboard before its corrections.
  let reviewed = false;
  let previous: Storyboard | null = null;
  const finish = (result: BlocksStepResult): BlocksStepResult => ({
    ...result,
    resultText: [...notes, result.resultText].filter(Boolean).join("\n"),
    usage,
    costUsd,
    escalation,
  });
  for (let failures = 0; ; ) {
    const round = await assembleAndCheck(ctx, manifests, blocks);
    usage = addUsage(usage, round.usage);
    if (round.costUsd !== undefined) costUsd = (costUsd ?? 0) + round.costUsd;
    if (round.resultText) notes.push(round.resultText);
    if (!round.ok) return finish({ ok: false, resultText: null });
    const { assembled, storyboard } = round as Required<Pick<BuildRound, "assembled" | "storyboard">>;
    if (round.checkOutput === undefined) {
      const snapped = await snapshot(ctx, assembled);
      const passed = `Check passé. ${storyboard.scenes.length} scènes, ${assembled.duration} s.`;
      if (!snapped || reviewed) return finish({ ok: true, resultText: passed });
      reviewed = true;
      const review = await visualCheck(ctx, manifests, storyboard);
      usage = addUsage(usage, review.usage);
      if (review.text) notes.push(review.text);
      if (!review.corrected) return finish({ ok: true, resultText: passed });
      // The corrections are assembled and checked like any storyboard; a check they break puts the previous one back.
      previous = storyboard;
      await saveStoryboard(ctx, review.corrected, manifests, []);
      continue;
    }
    if (previous) {
      await ctx.onEvent({ kind: "log", level: "error", text: "Les corrections du contrôle visuel font échouer le check : le storyboard précédent est remis." });
      notes.push("Corrections du contrôle visuel annulées : elles faisaient échouer le check.");
      await saveStoryboard(ctx, previous, manifests, []);
      previous = null;
      continue;
    }

    failures++;
    const escalating = failures === CHECK_REPAIRS;
    const model = escalating ? (ctx.escalationModel && ctx.escalationModel !== ctx.model ? ctx.escalationModel : null) : ctx.model;
    const failed = `Le check HyperFrames a échoué sur la composition assemblée :\n${round.checkOutput}`;
    if (failures > CHECK_REPAIRS || !model || !canCallModel(ctx)) return finish({ ok: false, resultText: failed });
    await ctx.onEvent({
      kind: "log",
      level: "info",
      text: escalating ? `Escalade : deuxième check en échec, ${model} corrige le storyboard.` : `Check en échec : ${model} corrige le storyboard.`,
    });
    const repaired = await storyboardStep({ ...ctx, model, escalationModel: escalating ? null : ctx.escalationModel, feedback: repairRequest(round.checkOutput) }, manifests, storyboard, {
      escalated: escalating,
    });
    usage = addUsage(usage, repaired.usage);
    escalation = mergeEscalation(escalation, repaired.escalation);
    if (!repaired.ok) return finish({ ok: false, resultText: `${failed}\n\nCorrection impossible : ${repaired.resultText}` });
    notes.push(`Check en échec : storyboard corrigé par ${model}.`);
  }
}

/** The format of the création, for the brief: a still has its slide count, a video its target duration. */
function briefFormat(ctx: BlocksContext): BriefFormat {
  const type = ctx.creation?.type ?? (ctx.format.frames ? (ctx.format.frames === 1 ? "image" : "carousel") : "video");
  return { type, width: ctx.format.width, height: ctx.format.height, durationSeconds: ctx.format.durationSeconds, frames: ctx.format.frames };
}

export function briefSystemPrompt(type: CreationType): string {
  const video = type === "video" || type === "realistic";
  return [
    "Tu es chef de projet dans un studio de contenus pour les réseaux sociaux. Tu transformes la demande saisie dans le studio en un brief clair, que le réalisateur suivra pour écrire le storyboard.",
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Règles :",
    "- `points` reprend mot pour mot les faits, chiffres, citations, offres, dates, étapes et liens de la demande : le storyboard n'utilisera que ceux-là. N'invente jamais de chiffre, de témoignage ni de promesse.",
    "- `keyMessage` : la phrase que le public doit retenir, en une ligne.",
    "- `callToAction` : l'action demandée, avec le lien ou le code s'il y en a un ; vide si la demande n'en donne pas.",
    "- `tone` : le ton, d'après la demande et la campagne.",
    video
      ? "- `audio.voice` vaut false si la demande veut une vidéo muette ou sans voix off, true sinon. `audio.music` est une description courte en anglais de la musique (ambiance, tempo, instrumental), ou null si la demande n'en veut pas."
      : "- Pas de son : `audio` vaut { \"voice\": false, \"music\": null }.",
    "- Ce que la demande ne dit pas : choisis la valeur la plus raisonnable et note ce choix dans `assumptions`.",
    "- Écris en français naturel, sans emoji.",
    "",
    "# Forme de la réponse",
    "",
    "Exactement ces champs (les valeurs ne sont qu'un exemple) :",
    "",
    "```json",
    JSON.stringify({
      title: "Thermo, le café chaud 3 heures",
      objective: "…",
      audience: "…",
      keyMessage: "…",
      points: ["…", "…"],
      callToAction: "…",
      tone: "…",
      audio: video ? { voice: true, music: "light lo-fi, instrumental, 85 bpm" } : { voice: false, music: null },
      assumptions: ["…"],
    }),
    "```",
  ].join("\n");
}

export function briefUserPrompt({ campaign, brief, format, assets }: { campaign: string; brief: Record<string, unknown>; format: string; assets: readonly string[] }): string {
  return [
    "## Campagne",
    "",
    campaign.trim() || "(pas de contexte de campagne)",
    "",
    "## Demande saisie dans le studio (JSON)",
    "",
    "```json",
    JSON.stringify(brief, null, 2),
    "```",
    "",
    `## Format\n\n${format}`,
    "",
    "## Fichiers fournis",
    "",
    assets.length ? assets.map((asset) => `- ${asset}`).join("\n") : "(aucun)",
    "",
    "Écris le brief.",
  ].join("\n");
}

const needsModel = (ctx: BlocksContext): BlocksStepResult | null =>
  !ctx.model
    ? { ok: false, resultText: "Aucun modèle pour le moteur blocs : choisis celui de l'étape dans les réglages IA." }
    : !canCallModel(ctx)
      ? { ok: false, resultText: "Clé OpenRouter absente : le moteur blocs ne peut pas appeler le modèle." }
      : null;

/** BRIEF.json from what was typed in the studio, and BRIEF.md generated from it for the storyboard and the review. */
async function briefStep(ctx: BlocksContext): Promise<BlocksStepResult> {
  const missing = needsModel(ctx);
  if (missing) return missing;
  if (!ctx.creation) return { ok: false, resultText: "Brief du studio absent : impossible d'écrire BRIEF.json." };
  const dir = videoDir(ctx);
  const format = briefFormat(ctx);
  const outcome = await structuredCall(ctx, {
    label: "Brief",
    name: "brief",
    schema: briefDocJsonSchema(),
    model: ctx.model!,
    escalationModel: ctx.escalationModel,
    messages: [
      { role: "system", content: briefSystemPrompt(format.type) },
      { role: "user", content: briefUserPrompt({ campaign: ctx.campaign, brief: ctx.creation.brief, format: briefFormatLine(format), assets: await availableAssets(dir) }) },
    ],
    check: async (content) => parseJsonAnswer(content, briefDocSchema),
  });
  if (!outcome.value) return { ok: false, resultText: `Brief refusé :\n- ${outcome.errors.join("\n- ")}`, usage: outcome.usage, escalation: outcome.escalation };
  // A still has no sound, whatever the model said.
  const doc = format.type === "video" || format.type === "realistic" ? outcome.value : { ...outcome.value, audio: { voice: false, music: null } };
  await writeFile(join(dir, "BRIEF.json"), `${JSON.stringify(doc, null, 2)}\n`);
  await writeFile(join(dir, "BRIEF.md"), renderBriefMd(doc, format));
  const summary = [doc.title, doc.keyMessage, doc.assumptions.length ? `${doc.assumptions.length} hypothèse(s) : ${doc.assumptions.join(" ; ")}` : "Aucune hypothèse."];
  return { ok: true, resultText: summary.join("\n"), usage: outcome.usage, escalation: outcome.escalation };
}

export function variablesSystemPrompt(): string {
  return [
    "Tu prépares un template de contenu pour les réseaux sociaux : il sera réutilisé en changeant des variables, puis rendu sans toi. Tu proposes ces variables ; l'utilisateur les valide avant le storyboard.",
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Règles :",
    "- Reprends chaque variable suggérée par l'utilisateur, puis ajoute celles que le brief rend évidentes : ce qui changera d'une déclinaison à l'autre (accroche, nom du produit, prix, date, texte du bouton, photo du produit). Garde fixe ce qui fait l'identité de la création (couleurs, logo, ton).",
    "- Peu de variables, chacune utile : 3 à 6 en général.",
    "- Le template est assemblé à partir de blocs : une variable n'est qu'un texte affiché ou le chemin d'une image, toujours de type `string`. Un prix ou une date s'écrit en texte (« 29 € », « Jusqu'au 30 novembre »).",
    "- `id` : minuscules, chiffres et _, en commençant par une lettre (ex. `headline`). `label` : en français, ce que l'utilisateur remplit. `default` : la valeur de la première version, tirée du brief.",
    "- Chaque texte affiché a `maxLength`, d'après la place qu'il aura : 20 à 40 pour une accroche ou un bouton, 60 à 90 pour une phrase. La valeur par défaut tient dans cette longueur.",
    "- Une image est un chemin vers un fichier fourni (`assets/uploads/…`), sans `maxLength`.",
    "",
    "# Forme de la réponse",
    "",
    "```json",
    JSON.stringify({
      variables: [
        { id: "headline", type: "string", label: "Accroche de l'offre", default: "-30 % sur le lin lavé", maxLength: 32 },
        { id: "product_photo", type: "string", label: "Photo du produit", default: "assets/uploads/produit.jpg" },
      ],
    }),
    "```",
  ].join("\n");
}

/** VARIABLES.json of a template on the blocks engine: a structured call, the user's comment applied to the current list. */
async function variablesStep(ctx: BlocksContext): Promise<BlocksStepResult> {
  const missing = needsModel(ctx);
  if (missing) return missing;
  const dir = videoDir(ctx);
  const briefPath = join(dir, "BRIEF.md");
  if (!(await exists(briefPath))) return { ok: false, resultText: "BRIEF.md absent : relance l'étape brief." };
  const current = ctx.feedback ? await readFile(join(dir, "VARIABLES.json"), "utf8").catch(() => null) : null;
  const suggested = ctx.creation?.brief.variables;
  const user = [
    "## Brief validé",
    "",
    (await readFile(briefPath, "utf8")).trim(),
    "",
    "## Fichiers fournis",
    "",
    (await availableAssets(dir)).map((asset) => `- ${asset}`).join("\n") || "(aucun)",
    ...(suggested ? ["", "## Variables suggérées par l'utilisateur", "", "```json", JSON.stringify(suggested, null, 2), "```"] : []),
    ...(current && ctx.feedback
      ? ["", "## Variables actuelles", "", "```json", current.trim(), "```", "", "## Demande de l'utilisateur", "", ctx.feedback.trim(), "", "Applique cette demande et renvoie la liste complète."]
      : ["", "Propose les variables de ce template."]),
  ].join("\n");
  const outcome = await structuredCall(ctx, {
    label: "Variables",
    name: "variables",
    schema: blocksVariablesJsonSchema(),
    model: ctx.model!,
    escalationModel: ctx.escalationModel,
    messages: [
      { role: "system", content: variablesSystemPrompt() },
      { role: "user", content: user },
    ],
    check: async (content) => {
      const parsed = parseJsonAnswer(content, blocksVariablesAnswerSchema);
      return { value: parsed.value?.variables ?? null, errors: parsed.errors };
    },
  });
  if (!outcome.value) return { ok: false, resultText: `Variables refusées :\n- ${outcome.errors.join("\n- ")}`, usage: outcome.usage, escalation: outcome.escalation };
  const variables: CompositionVariable[] = outcome.value;
  await writeFile(join(dir, "VARIABLES.json"), `${JSON.stringify(variables, null, 2)}\n`);
  return {
    ok: true,
    resultText: variables.map((variable) => `${variable.id} : ${variable.label}`).join("\n"),
    usage: outcome.usage,
    escalation: outcome.escalation,
  };
}

/** A template's `VARIABLES.json`, which the blocks can show only as texts and images; a string explains a refusal. */
async function readContract(ctx: BlocksContext): Promise<StoryboardFormat["variables"] | string> {
  const path = join(videoDir(ctx), "VARIABLES.json");
  if (!(await exists(path))) return null;
  let parsed;
  try {
    parsed = compositionVariablesSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    return `VARIABLES.json illisible : ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!parsed.success) return `VARIABLES.json invalide : ${parsed.error.issues.map((issue) => issue.message).join(" ; ")}`;
  const unbindable = parsed.data.filter((variable) => !BINDABLE_VARIABLE_TYPES.includes(variable.type));
  if (unbindable.length)
    return `Le moteur blocs ne montre que des variables texte ou image (type string) : ${unbindable.map((variable) => `${variable.id} (${variable.type})`).join(", ")}. Retire-les ou change leur type dans les variables du template.`;
  return parsed.data;
}

/** What `scripts/shots.mjs --estimate` prints: the cost of the chosen scenes (USD) and what was spent already. */
type ShotEstimate = { keyframes: number; draft: number; final: number; spentUsd: number; unpriced: string[] };

const BUDGET_FILE = "shots_budget.json";

const GUARD_FILE = "shots_guard.json";
const GUARD_LABELS: Record<RefusedShot["verdict"], string> = { real_person: "personne réelle", brand: "marque sans droits" };

/** `shots_guard.json`: the verdicts already given (by prompt and brief), and the shots refused by the last run. */
type GuardFile = { verdicts: Record<string, { verdict: ShotGuardVerdict; reason: string }>; refused: { step: ShotStep; shots: RefusedShot[] } | null };

export function shotGuardSystemPrompt(): string {
  return [
    "Tu contrôles les plans d'une publicité avant qu'un modèle vidéo les génère. Pour chaque plan, donne un verdict :",
    "- `real_person` : le plan montre une personne réelle reconnaissable : nommée (célébrité, personnalité, sportif, élu, client, collègue), désignée pour qu'on la reconnaisse (« l'acteur de… », un sosie), ou le visage d'une photo fournie.",
    "- `brand` : il montre une marque, un logo, un produit ou un personnage protégé que la campagne n'a pas le droit d'utiliser. La marque et les produits de la campagne, décrits dans le brief, sont permis.",
    "- `ok` sinon : des personnes anonymes (« a woman in her thirties »), des objets génériques, des lieux sont permis. Un style (« 35mm film ») n'est pas une personne.",
    "Pour un refus, `reason` dit en une phrase courte, en français, ce qui pose problème ; pour `ok`, `reason` est vide. Réponds pour chaque plan de la liste, avec son id.",
  ].join("\n");
}

/**
 * Refuses, before any fal call, the shots whose prompt shows a real person or a brand without rights. A verdict is
 * kept by prompt (and brief): an unchanged shot is not asked again. Without an answer, nothing goes to fal.
 */
async function guardShots(ctx: BlocksContext, storyboard: Storyboard, ids: readonly string[]): Promise<{ refused: RefusedShot[]; error?: string; usage?: TokenUsage }> {
  const dir = videoDir(ctx);
  const file: GuardFile = JSON.parse((await readFile(join(dir, GUARD_FILE), "utf8").catch(() => "null")) ?? "null") ?? { verdicts: {}, refused: null };
  const brief = await readFile(join(dir, "BRIEF.md"), "utf8").catch(() => "");
  const shots = storyboard.scenes.filter((scene) => scene.shot && ids.includes(scene.id));
  const keyOf = (scene: (typeof shots)[number]) =>
    createHash("sha256").update(JSON.stringify([scene.shot!.prompt, scene.shot!.camera, storyboard.style ?? "", brief])).digest("hex").slice(0, 32);
  const unknown = shots.filter((scene) => !file.verdicts[keyOf(scene)]);
  let usage: TokenUsage | undefined;
  if (unknown.length) {
    if (!ctx.model || !canCallModel(ctx)) return { refused: [], error: "aucun modèle pour contrôler les prompts" };
    await ctx.onEvent({ kind: "log", level: "info", text: `Contrôle des prompts (personnes réelles, marques) : ${unknown.map((scene) => scene.id).join(", ")}.` });
    const outcome = await structuredCall(ctx, {
      label: "Contrôle des prompts",
      name: "shot_guard",
      schema: shotGuardJsonSchema(),
      model: ctx.model,
      escalationModel: ctx.escalationModel,
      messages: [
        { role: "system", content: shotGuardSystemPrompt() },
        {
          role: "user",
          content: [
            "# Brief de la campagne",
            "",
            brief.trim() || "(absent)",
            "",
            "# Plans à contrôler",
            "",
            ...(storyboard.style ? [`Style commun : ${storyboard.style}`, ""] : []),
            ...unknown.map((scene) => `- ${scene.id} : ${scene.shot!.prompt}${scene.shot!.camera ? ` (caméra : ${scene.shot!.camera})` : ""}`),
          ].join("\n"),
        },
      ],
      check: async (content) => {
        const parsed = parseJsonAnswer(content, shotGuardSchema);
        const answered = new Set(parsed.value?.shots.map((shot) => shot.id) ?? []);
        const missing = unknown.filter((scene) => !answered.has(scene.id)).map((scene) => scene.id);
        return parsed.value && missing.length ? { value: null, errors: [`plans sans verdict : ${missing.join(", ")}`] } : parsed;
      },
    }).catch((error: unknown) => ({ value: null, errors: [error instanceof Error ? error.message : String(error)], usage: undefined }));
    usage = outcome.usage;
    if (!outcome.value) return { refused: [], error: outcome.errors.join(" ; "), usage };
    for (const scene of unknown) {
      const answer = outcome.value.shots.find((shot) => shot.id === scene.id)!;
      file.verdicts[keyOf(scene)] = { verdict: answer.verdict, reason: answer.reason };
    }
  }
  const refused = shots.flatMap((scene): RefusedShot[] => {
    const { verdict, reason } = file.verdicts[keyOf(scene)];
    return verdict === "ok" ? [] : [{ id: scene.id, verdict, reason }];
  });
  file.refused = refused.length ? { step: ctx.step as ShotStep, shots: refused } : null;
  await writeFile(join(dir, GUARD_FILE), `${JSON.stringify(file, null, 2)}\n`);
  return { refused, usage };
}

/** An amount in dollars: three decimals under ten cents, where a keyframe's price would read 0.00 $. */
const usdText = (usd: number) => `${usd.toFixed(usd > 0 && usd < 0.1 ? 3 : 2)} $`;
const eurText = (eur: number) => `${eur.toFixed(2).replace(/\.00$/, "")} €`;

/**
 * Keyframes or shots of a realistic création, generated by `scripts/shots.mjs` through fal. A comment first rewrites
 * the storyboard (the shots' prompts) with the model; the shots it changed, and those asked for (`only`), are then
 * generated again. Above the budget, the step stops and waits for the user's confirmation (`shots_budget.json`).
 */
async function shotStep(ctx: BlocksContext, manifests: BlockManifest[], step: ShotStep): Promise<BlocksStepResult> {
  const dir = videoDir(ctx);
  const read = await readStoryboard(ctx, manifests);
  if (!read.storyboard) return { ok: false, resultText: read.errors.join("\n") };
  let storyboard = read.storyboard;
  const asked = ctx.shots?.only ?? [];
  let usage: TokenUsage | undefined;
  let escalation: Escalation | undefined;
  /** Scenes whose keyframe must be made again before their shot: a prompt the comment changed. */
  let redrawn: string[] = [];
  let targets: string[];
  if (ctx.feedback) {
    const feedback = asked.length
      ? `Ne modifie que ${asked.join(", ")} : leur plan généré (shot.prompt, shot.camera) et au besoin leur durée. ${ctx.feedback}`
      : ctx.feedback;
    const rewritten = await storyboardStep({ ...ctx, feedback }, manifests, storyboard);
    if (!rewritten.ok) return rewritten;
    usage = rewritten.usage;
    escalation = rewritten.escalation;
    const before = new Map(storyboard.scenes.map((scene) => [scene.id, JSON.stringify(scene.shot ?? null)]));
    storyboard = (await readStoryboard(ctx, manifests)).storyboard!;
    redrawn = storyboard.scenes.filter((scene) => scene.shot && before.get(scene.id) !== JSON.stringify(scene.shot)).map((scene) => scene.id);
    targets = [...new Set([...asked, ...redrawn])];
  } else {
    targets = asked.length ? asked : storyboard.scenes.filter((scene) => scene.shot).map((scene) => scene.id);
  }
  // A shot never generated (refused by the guardrail, a run that failed) is generated with the ones asked for; the
  // final pass only takes the shots chosen for it.
  const pending = await Promise.all(
    storyboard.scenes
      .filter((scene) => scene.shot && ctx.shots?.pass !== "final")
      .map(async (scene) => ((await exists(join(dir, step === "keyframes" ? shotKeyframePath(scene.id) : shotVideoPath(scene.id)))) ? null : scene.id)),
  );
  targets = [...new Set([...targets, ...pending.filter((id): id is string => id !== null)])];
  targets = targets.filter((id) => storyboard.scenes.some((scene) => scene.id === id && scene.shot));
  if (!targets.length) return { ok: true, resultText: storyboard.scenes.some((scene) => scene.shot) ? "Aucun plan à générer de nouveau." : "Le storyboard n'a aucun plan généré.", usage, escalation };

  const guard = await guardShots(ctx, storyboard, targets);
  usage = addUsage(usage, guard.usage);
  if (guard.error) return { ok: false, resultText: `Contrôle des prompts impossible, rien n'est parti chez fal : ${guard.error}`, usage, escalation };
  if (guard.refused.length) {
    const lines = guard.refused.map((shot) => `- ${shot.id} (${GUARD_LABELS[shot.verdict]}) : ${shot.reason}`);
    return {
      ok: false,
      resultText: [`Plans refusés, rien n'est parti chez fal :`, ...lines, "Corrige leur prompt par un commentaire sur le plan : des personnes anonymes, la marque de la campagne."].join("\n"),
      usage,
      escalation,
    };
  }

  const pass: ShotPass = ctx.shots?.pass ?? "draft";
  const script = ["scripts/shots.mjs", `videos/${ctx.slug}`];
  const aspect = aspectOf(ctx.format.width, ctx.format.height) ?? "9:16";
  // Above the budget, nothing is generated until the user confirms.
  const estimateRun = await runCommand(ctx, "node", [...script, "--estimate", "--only", targets.join(",")], ctx.timeoutMs);
  const estimate = JSON.parse(estimateRun.output.trim().split("\n").at(-1) ?? "{}") as Partial<ShotEstimate>;
  if (estimateRun.code !== 0 || estimate.spentUsd === undefined) return { ok: false, resultText: `Estimation des plans impossible :\n${tail(estimateRun.output)}`, usage, escalation };
  const keyframes = step === "keyframes" ? targets : redrawn.filter((id) => targets.includes(id));
  const cost = step === "keyframes" ? (estimate.keyframes ?? 0) : (estimate[pass] ?? 0) + (keyframes.length ? ((estimate.keyframes ?? 0) * keyframes.length) / targets.length : 0);
  const budgetUsd = (ctx.shots?.budgetEur ?? REALISTIC_BUDGET_EUR) * USD_PER_EUR;
  const unpriced = estimate.unpriced ?? [];
  const over = estimate.spentUsd + cost > budgetUsd;
  if ((over || unpriced.length) && !ctx.shots?.confirmBudget) {
    const blocked = { step, only: targets, pass, estimateUsd: Number(cost.toFixed(4)), spentUsd: estimate.spentUsd, budgetUsd: Number(budgetUsd.toFixed(2)), unpriced, at: new Date().toISOString() };
    await writeFile(join(dir, BUDGET_FILE), `${JSON.stringify(blocked, null, 2)}\n`);
    const why = unpriced.length
      ? `Prix inconnu au catalogue pour ${unpriced.join(", ")} : le coût ne peut pas être estimé.`
      : `Ces plans coûteraient environ ${usdText(cost)} ; avec les ${usdText(estimate.spentUsd)} déjà dépensés, la création dépasserait son budget de ${usdText(budgetUsd)} (${eurText(budgetUsd / USD_PER_EUR)}).`;
    return { ok: false, resultText: `${why} Confirme le dépassement depuis la revue pour lancer la génération.`, usage, escalation };
  }
  await rm(join(dir, BUDGET_FILE), { force: true });

  // A shot whose prompt changed needs a new keyframe first.
  const runs: [string, string[]][] = step === "keyframes" ? [["keyframes", targets]] : [...(keyframes.length ? [["keyframes", keyframes] as [string, string[]]] : []), ["shots", targets]];
  let costUsd = 0;
  for (const [names, ids] of runs) {
    const run = await runCommand(ctx, "node", [...script, "--steps", names, "--only", ids.join(","), "--pass", pass, "--aspect", aspect], ctx.timeoutMs);
    costUsd += Number(/^fal-cost-usd: ([\d.]+)$/m.exec(run.output)?.[1] ?? 0);
    if (run.code !== 0) return { ok: false, resultText: `scripts/shots.mjs a échoué (code ${run.code}) :\n${tail(run.output)}`, usage, costUsd, escalation };
  }
  const what = step === "keyframes" ? "Images clés" : pass === "final" ? "Plans en rendu final" : "Plans (brouillon)";
  // Approving the keyframes animates every shot, not only the ones drawn again.
  const all = step === "keyframes" ? await runCommand(ctx, "node", [...script, "--estimate"], ctx.timeoutMs) : null;
  const draft = all?.code === 0 ? (JSON.parse(all.output.trim().split("\n").at(-1) ?? "{}") as Partial<ShotEstimate>).draft : undefined;
  const next = draft !== undefined ? ` Plans à générer ensuite : environ ${usdText(draft)} en brouillon.` : "";
  return { ok: true, resultText: `${what} : ${targets.join(", ")}. Coût estimé : ${usdText(costUsd)}.${next}`, usage, costUsd, escalation };
}

/** A realistic création is built only once every generated shot has its video. */
async function missingShots(ctx: BlocksContext, storyboard: Storyboard): Promise<string[]> {
  const missing: string[] = [];
  for (const scene of storyboard.scenes.filter((candidate) => candidate.shot))
    if (!(await exists(join(videoDir(ctx), shotVideoPath(scene.id))))) missing.push(scene.id);
  return missing;
}

/**
 * A step of the blocks engine. A comment on the storyboard or on the build rewrites STORYBOARD.json with the model
 * (never the HTML), and a build comment then assembles again.
 */
export async function runBlocksStep(ctx: BlocksContext): Promise<BlocksStepResult> {
  if (ctx.step === "brief") return briefStep(ctx);
  if (ctx.step === "variables") return variablesStep(ctx);
  const loaded = await loadBlocks(ctx.workspaceDir);
  // The storyboard picks among the blocks of the création's family; assembling still knows every block.
  const manifests = blocksOfFamily(loaded.manifests, blockFamilyOf(ctx.creation?.brief));
  const { blocks } = loaded;
  const contract = await readContract(ctx);
  if (typeof contract === "string") return { ok: false, resultText: contract };
  if (contract) ctx = { ...ctx, format: { ...ctx.format, variables: contract } };
  if (ctx.step === "storyboard") {
    const current = ctx.feedback ? (await readStoryboard(ctx, manifests)).storyboard : null;
    const written = await storyboardStep(ctx, manifests, current);
    // The frames help the review, they do not decide it: a planche that cannot be drawn leaves the text one.
    if (written.ok) await renderPlanche(ctx, manifests, blocks).catch((error: unknown) => ctx.onEvent({ kind: "log", level: "error", text: `Planche sans images : ${error instanceof Error ? error.message : String(error)}` }));
    return written;
  }
  if (ctx.step === "keyframes" || ctx.step === "shots") return shotStep(ctx, manifests, ctx.step);
  if (ctx.step === "essai") return trialStep(ctx, manifests, blocks);
  if (ctx.step === "media") return mediaStep(ctx, manifests);
  if (ctx.step === "build") {
    let usage: TokenUsage | undefined;
    let escalation: Escalation | undefined;
    let staleVoice = false;
    // An image has no storyboard step: its build writes STORYBOARD.json first.
    const missing = !(await exists(join(videoDir(ctx), "STORYBOARD.json")));
    if (ctx.feedback || missing) {
      const current = missing ? null : (await readStoryboard(ctx, manifests)).storyboard;
      const rewritten = await storyboardStep(ctx, manifests, current);
      if (!rewritten.ok) return rewritten;
      usage = rewritten.usage;
      escalation = rewritten.escalation;
      const after = (await readStoryboard(ctx, manifests)).storyboard;
      const spoken = (storyboard: Storyboard | null) => JSON.stringify(storyboard?.scenes.map((scene) => scene.voiceover) ?? []);
      staleVoice = spoken(current) !== spoken(after) && (await exists(join(videoDir(ctx), "audio_meta.json")));
    }
    if (ctx.format.realistic) {
      const storyboard = (await readStoryboard(ctx, manifests)).storyboard;
      const missingVideos = storyboard ? await missingShots(ctx, storyboard) : [];
      if (missingVideos.length) return { ok: false, resultText: `Plans générés absents (${missingVideos.join(", ")}) : relance l'étape plans.`, usage, escalation };
    }
    const built = await buildStep(ctx, manifests, blocks);
    const warning = staleVoice ? "\nLa voix off a changé dans le storyboard : relance l'étape médias pour réenregistrer la voix." : "";
    return { ...built, resultText: `${built.resultText ?? ""}${warning}`, usage: addUsage(usage, built.usage), escalation: mergeEscalation(escalation, built.escalation) };
  }
  return { ok: false, resultText: `Le moteur blocs ne gère pas l'étape « ${ctx.step} ».` };
}

/** Où l'essai est rendu, dans le dossier de la création. */
export const TRIAL_VIDEO = "essai/essai.mp4";

/**
 * L'essai d'abord : les premières scènes (~15 s), assemblées et rendues en brouillon, pour juger le style, la voix et
 * le rythme avant la composition complète, qui le remplace. Un retour réécrit d'abord le storyboard, comme au build.
 */
async function trialStep(ctx: BlocksContext, manifests: BlockManifest[], blocks: Map<string, LoadedBlock>): Promise<BlocksStepResult> {
  let usage: TokenUsage | undefined;
  let escalation: Escalation | undefined;
  if (ctx.feedback) {
    const current = (await readStoryboard(ctx, manifests)).storyboard;
    const rewritten = await storyboardStep(ctx, manifests, current);
    if (!rewritten.ok) return rewritten;
    usage = rewritten.usage;
    escalation = rewritten.escalation;
  }
  // Une vidéo courte tient entière dans l'essai : la composition la montrera aussi vite, l'essai serait un doublon.
  const current = (await readStoryboard(ctx, manifests)).storyboard;
  const metaPath = join(videoDir(ctx), "audio_meta.json");
  const audio = (await exists(metaPath)) ? (JSON.parse(await readFile(metaPath, "utf8")) as AudioMeta) : null;
  const preview = current ? trialStoryboard(current, audio) : null;
  if (preview?.whole) {
    return { ok: true, skipped: true, resultText: `Vidéo courte (${Math.round(preview.duration)} s) : l'essai serait la vidéo entière, je passe directement à la composition.`, usage, escalation };
  }
  let summary = "";
  const round = await assembleAndCheck(ctx, manifests, blocks, {
    check: false,
    cut: (storyboard, audio) => {
      const trial = trialStoryboard(storyboard, audio);
      const seconds = Math.round(trial.duration);
      summary = trial.whole
        ? `Essai de ${seconds} s : la vidéo entière, en brouillon.`
        : `Essai de ${seconds} s : ${trial.storyboard.scenes.length} scènes sur ${storyboard.scenes.length}, en brouillon.`;
      return trial.storyboard;
    },
  });
  usage = addUsage(usage, round.usage);
  if (!round.ok) return { ok: false, resultText: round.resultText, usage, escalation };
  const cli = await pinnedHyperframes(ctx.workspaceDir);
  const output = `videos/${ctx.slug}/${TRIAL_VIDEO}`;
  await mkdir(join(videoDir(ctx), dirname(TRIAL_VIDEO)), { recursive: true });
  const render = await runCommand(ctx, "npx", ["--yes", cli, "render", `videos/${ctx.slug}`, "-o", output, "--quality", "draft", "--quiet"], ctx.timeoutMs);
  if (render.code !== 0) return { ok: false, resultText: `Rendu de l'essai impossible (code ${render.code}) :\n${tail(render.output)}`, usage, escalation };
  return { ok: true, resultText: summary, usage, escalation };
}
