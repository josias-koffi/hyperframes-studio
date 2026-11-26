import { z } from "zod";
import { ASPECTS, aspectOf, type Aspect } from "./creations";
import { escapeHtml } from "./editor/html-tree";
import type { CompositionVariable } from "./variables";

/**
 * The blocks engine: the model only picks blocks and fills their props in `STORYBOARD.json`, validated here; the
 * composition is then assembled by code (`assembleVideo`). A block is a folder `workspace/blocks/<id>/` holding its
 * manifest (`block.json`, read by the model) and its sub-composition (`block.html`, a template with `{{prop}}`
 * placeholders).
 */

export const BLOCK_PROP_TYPES = ["text", "color", "image", "video", "enum"] as const;
export type BlockPropType = (typeof BLOCK_PROP_TYPES)[number];

const propIdSchema = z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/);
const slugIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/);

export const blockPropSchema = z.object({
  type: z.enum(BLOCK_PROP_TYPES),
  /** What the prop is, in French, for the model and the review. */
  label: z.string().min(1),
  required: z.boolean().default(true),
  /** Characters the layout can hold on screen; only for `text`. */
  maxLength: z.number().int().positive().optional(),
  /** Used when an optional prop is left out. */
  default: z.string().optional(),
  /** Allowed values of an `enum`. */
  options: z.array(z.string().min(1)).optional(),
  /**
   * A text or image prop can carry a template variable (`data-var-text`, `data-var-src` on its element); false when
   * the block's script reads or rewrites the value (a number it counts up).
   */
  bindable: z.boolean().default(true),
});
export type BlockProp = z.infer<typeof blockPropSchema>;

/**
 * A sound on a moment of a block: the sync point of the sound meets `at` seconds from the scene's start. `sounds` are
 * library ids (SFX Kit). With `each`, one moment per non-empty prop, `step` apart (the block's own spacing, the
 * smaller of `stepMax` and `stepShare` × duration ÷ count), the i-th one taking the i-th sound. With `span`, the
 * action lasts the smaller of `max` and `share` × duration, and the sound whose length fits it is taken. With
 * `numberProp`, only when that prop is a number the block counts up.
 */
export const soundCueSchema = z.object({
  sounds: z.array(z.string().regex(/^sfx-[a-z0-9-]+$/)).min(1),
  at: z.number().nonnegative(),
  each: z.object({ props: z.array(z.string()).min(1), stepMax: z.number().positive(), stepShare: z.number().positive().max(1) }).optional(),
  span: z.object({ max: z.number().positive(), share: z.number().positive().max(1) }).optional(),
  numberProp: z.string().optional(),
});
export type SoundCue = z.infer<typeof soundCueSchema>;

export const blockManifestSchema = z.object({
  id: slugIdSchema,
  /**
   * The family whose layout and motion the block shares (`neutral`, `editorial`…): a video takes its scenes from one
   * family. A block without a family (captions, footage, a device) goes with every family.
   */
  family: slugIdSchema.optional(),
  name: z.string().min(1),
  /** One sentence: what the block shows. */
  description: z.string().min(1),
  /** When the model should pick it. */
  useWhen: z.string().min(1),
  props: z.record(propIdSchema, blockPropSchema),
  /** Seconds a scene of this block may last. */
  duration: z.object({ min: z.number().positive(), max: z.number().positive(), default: z.number().positive() }),
  /** Frames the layout supports; every frame when absent. */
  aspects: z.array(z.enum(Object.keys(ASPECTS) as [Aspect, ...Aspect[]])).optional(),
  /** A scene fills the frame in turn; an overlay sits above the scenes it spans, on a transparent background. */
  kind: z.enum(["scene", "overlay"]).default("scene"),
  /** What the storyboard must have for the block to work: `voice` for captions that follow the spoken words. */
  requires: z.array(z.enum(["voice"])).default([]),
  /**
   * An overlay that takes the bottom band of the frame (the captions): the blocks under it get `{{@safeBottom}}`,
   * the pixels to keep free of text at the bottom.
   */
  safeArea: z.enum(["bottom"]).optional(),
  /** The scene blocks an overlay may cover (a name band goes over a photo, not over a list); any when absent. */
  onlyOver: z.array(slugIdSchema).optional(),
  /** Props of a good use of the block: shown to the model, and filled in the tests of every shipped block. */
  example: z.record(z.string(), z.string()).optional(),
  /** The sounds the block's own moments call for (`soundCues`): never one on an entrance or an exit, never a whoosh. */
  sfx: z.array(soundCueSchema).optional(),
});
export type BlockManifest = z.infer<typeof blockManifestSchema>;

/** The family of a création made with blocks before families existed, or whose brief names none. */
export const DEFAULT_BLOCK_FAMILY = "neutral";

/** The families shipped with the app, as the studio names them; a family of the user's own blocks shows its id. */
export const BLOCK_FAMILIES: Readonly<Record<string, { name: string; description: string }>> = {
  neutral: { name: "Neutre", description: "Aplats francs, sans empattements, mouvements vifs : direct et efficace." },
  editorial: { name: "Éditorial", description: "Papier, empattements, filets et italiques : la tenue d'un magazine, mouvements posés." },
};

/** The family a création's brief chose (`brief.family`), or the default one. */
export function blockFamilyOf(brief: Readonly<Record<string, unknown>> | null | undefined): string {
  return typeof brief?.family === "string" && brief.family ? brief.family : DEFAULT_BLOCK_FAMILY;
}

/** The blocks a storyboard of that family may use: its own, and those of no family (captions, footage, devices). */
export function blocksOfFamily<T extends Pick<BlockManifest, "family">>(manifests: readonly T[], family: string): T[] {
  return manifests.filter((manifest) => !manifest.family || manifest.family === family);
}

/** The scene a block cannot cover: an agent writes its sub-composition from `props.description`. */
export const CUSTOM_BLOCK = "custom";
/** Scenes written by an agent in one storyboard: each one costs a turn of a strong model. */
export const MAX_CUSTOM_SCENES = 2;
const CUSTOM_DESCRIPTION_MAX = 600;

/**
 * A shot of a realistic création, generated by fal: a keyframe from `prompt` (and `reference`, a supplied image),
 * then a video from that keyframe. The studio puts it in the scene's video prop (`shotVideoPath`).
 */
export const storyboardShotSchema = z.object({
  /** English, what the camera sees: subject, action, place, light. The storyboard's `style` is added to it. */
  prompt: z.string().min(1).max(600),
  /** English camera move: « slow dolly-in », « static », « handheld pan left ». */
  camera: z.string().max(120).default(""),
  /** A supplied image the keyframe starts from (`assets/uploads/…`), sent to fal only with the user's consent. */
  reference: z.string().optional(),
  /** Whether the shot keeps the sound the video model generates; the music then plays under it. */
  audio: z.boolean().default(false),
});
export type StoryboardShot = z.infer<typeof storyboardShotSchema>;

/** Shots in one storyboard: each one is paid by the second, twice with the final pass. */
export const MAX_SHOTS = 8;

export const shotVideoPath = (sceneId: string) => `assets/shots/${sceneId}.mp4`;
export const shotKeyframePath = (sceneId: string) => `assets/shots/${sceneId}.png`;

/** How a scene comes in over the previous one. */
export const TRANSITIONS = ["cut", "fade", "slide-up"] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** Seconds two scenes overlap when the second one comes in with a fade or a slide. */
export const TRANSITION_SECONDS = 0.5;
/** Silence kept after a scene's voice before the next scene. */
export const VOICE_TAIL_SECONDS = 0.4;

export const storyboardSceneSchema = z.object({
  id: z.string().regex(/^s[0-9]{1,2}$/),
  /** Short name of the scene, in French, shown in the review and the editor. */
  title: z.string().min(1).max(80),
  block: slugIdSchema,
  duration: z.number().positive().max(30),
  props: z.record(z.string(), z.string()),
  /** Spoken text of the scene, in the création's language; empty when nothing is said. */
  voiceover: z.string().max(400).default(""),
  transition: z.enum(TRANSITIONS).default("cut"),
  /** In a template, the props that show a variable of `VARIABLES.json`: prop → variable id. */
  variables: z.record(z.string(), z.string()).default({}),
  /** A realistic création's generated shot, shown by the block's video prop; null or absent for any other scene. */
  shot: storyboardShotSchema.nullish(),
});
export type StoryboardScene = z.infer<typeof storyboardSceneSchema>;

const sceneIdSchema = z.string().regex(/^s[0-9]{1,2}$/);

/** A block laid over the scenes from the start of `from` to the end of `to`: a lower third, the captions. */
export const storyboardOverlaySchema = z.object({
  id: z.string().regex(/^o[0-9]{1,2}$/),
  block: slugIdSchema,
  from: sceneIdSchema,
  to: sceneIdSchema,
  props: z.record(z.string(), z.string()),
});
export type StoryboardOverlay = z.infer<typeof storyboardOverlaySchema>;

export const storyboardSchema = z.object({
  version: z.literal(1),
  title: z.string().min(1).max(120),
  audio: z.object({
    voice: z.boolean(),
    /** English prompt of the music bed (mood, tempo, instrumental), or null for none. */
    music: z.string().max(300).nullable(),
  }),
  scenes: z.array(storyboardSceneSchema).min(1).max(20),
  overlays: z.array(storyboardOverlaySchema).max(8).default([]),
  /** A realistic création: the look added to every shot's prompt (« cinematic, 35mm, shallow depth of field »). */
  style: z.string().max(200).optional(),
});
export type Storyboard = z.infer<typeof storyboardSchema>;

export type StoryboardFormat = {
  width: number;
  height: number;
  durationSeconds?: number | null;
  /** A template's validated contract (`VARIABLES.json`): every variable is shown by at least one prop. */
  variables?: readonly CompositionVariable[] | null;
  /** A still: its number of slides (an image has 1), one scene each, without sound, overlays or custom scene. */
  frames?: number | null;
  /** A realistic video: scenes may carry a generated shot (`shot`), shown by a video block. */
  realistic?: boolean;
};

/** The variables a block can show: a text or an image path. */
export const BINDABLE_VARIABLE_TYPES: readonly CompositionVariable["type"][] = ["string"];

const COLOR = /^#[0-9a-fA-F]{6}$/;

/** A path the composition can load: inside the création's `assets/`, without leaving it. */
export function isAssetPath(value: string): boolean {
  return /^assets\/[^\s"'<>\\]+$/.test(value) && !value.split("/").includes("..");
}

/** An asset of the library (`library/catalog.json`), copied into `assets/library/` when the video is assembled. */
export const LIBRARY_REF_PREFIX = "library:";

export function isLibraryRef(value: string): boolean {
  return /^library:[a-z0-9][a-z0-9-]{1,80}$/.test(value);
}

export const VIDEO_EXTENSIONS = /\.(mp4|webm|mov)$/i;
export const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

/** The prop of a block that shows a video: where a generated shot goes. */
export function videoProp(manifest: BlockManifest): string | null {
  return Object.entries(manifest.props).find(([, prop]) => prop.type === "video")?.[0] ?? null;
}

export type StoryboardCheck = { errors: string[]; warnings: string[] };

/**
 * What the schema cannot say: blocks that exist, props that fit them, a length close to the asked one. The errors
 * go back to the model, which answers again; the warnings are shown in the review.
 */
export function validateStoryboard(storyboard: Storyboard, manifests: readonly BlockManifest[], format: StoryboardFormat): StoryboardCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const ofKind = (kind: BlockManifest["kind"]) => manifests.filter((manifest) => manifest.kind === kind).map((manifest) => manifest.id);
  const aspect = aspectOf(format.width, format.height);
  const seen = new Set<string>();

  if (storyboard.audio.voice && !storyboard.scenes.some((scene) => scene.voiceover.trim()))
    errors.push("audio.voice vaut true mais aucune scène n'a de `voiceover`.");
  if (!storyboard.audio.voice && storyboard.scenes.some((scene) => scene.voiceover.trim()))
    errors.push("audio.voice vaut false : laisse tous les `voiceover` vides, ou mets `voice` à true.");

  /** The rules every block shares: its frames, its props, what it needs from the storyboard. */
  const checkBlock = (where: string, manifest: BlockManifest, props: Record<string, string>) => {
    if (aspect && manifest.aspects && !manifest.aspects.includes(aspect))
      errors.push(`${where} : le bloc ${manifest.id} ne gère pas le cadre ${aspect}.`);
    if (manifest.requires.includes("voice") && !storyboard.audio.voice)
      errors.push(`${where} : le bloc ${manifest.id} suit la voix off, qui est absente (audio.voice vaut false).`);
    for (const key of Object.keys(props)) {
      if (!manifest.props[key]) errors.push(`${where} : prop « ${key} » inconnue du bloc ${manifest.id}.`);
    }
    for (const [key, prop] of Object.entries(manifest.props)) {
      const value = props[key];
      if (value === undefined || value.trim() === "") {
        if (prop.required && prop.default === undefined) errors.push(`${where} : prop obligatoire « ${key} » (${prop.label}) absente.`);
        continue;
      }
      if (prop.type === "text" && prop.maxLength && value.length > prop.maxLength)
        errors.push(`${where} : « ${key} » fait ${value.length} caractères, ${prop.maxLength} au plus. Raccourcis-le.`);
      if (prop.type === "color" && !COLOR.test(value)) errors.push(`${where} : « ${key} » doit être une couleur #RRGGBB.`);
      if (prop.type === "image" && !isAssetPath(value) && !isLibraryRef(value))
        errors.push(`${where} : « ${key} » doit être un chemin du dossier de la création, commençant par assets/, ou un asset library:<id>.`);
      if (prop.type === "video" && !(isAssetPath(value) && VIDEO_EXTENSIONS.test(value)))
        errors.push(`${where} : « ${key} » doit être une vidéo du dossier de la création (assets/….mp4, .webm ou .mov).`);
      if (prop.type === "enum" && prop.options && !prop.options.includes(value))
        errors.push(`${where} : « ${key} » doit valoir ${prop.options.join(", ")}.`);
    }
  };

  const byVariable = new Map((format.variables ?? []).map((variable) => [variable.id, variable]));
  /** A template's props bound to its variables: a text or image prop, a variable of the contract that fits it. */
  const checkBindings = (where: string, manifest: BlockManifest, scene: StoryboardScene) => {
    for (const [key, id] of Object.entries(scene.variables)) {
      const prop = manifest.props[key];
      const variable = byVariable.get(id);
      if (!format.variables) errors.push(`${where} : scenes[].variables ne sert qu'aux templates, laisse-le vide.`);
      else if (!variable) errors.push(`${where} : variable « ${id} » inconnue. Variables du template : ${[...byVariable.keys()].join(", ")}.`);
      else if (!prop) errors.push(`${where} : variables lie une prop « ${key} » inconnue du bloc ${manifest.id}.`);
      else if ((prop.type !== "text" && prop.type !== "image") || !prop.bindable)
        errors.push(`${where} : la prop « ${key} » du bloc ${manifest.id} ne peut pas porter de variable (seuls les textes et les images le peuvent).`);
      else if (!BINDABLE_VARIABLE_TYPES.includes(variable.type)) errors.push(`${where} : la variable « ${id} » est de type ${variable.type}, une prop ne montre qu'un texte ou une image.`);
      else if (prop.type === "image" && !isAssetPath(String(variable.default)))
        errors.push(`${where} : la variable « ${id} » liée à l'image « ${key} » doit valoir un chemin assets/….`);
      else if (prop.type === "text" && prop.maxLength && variable.type === "string" && (variable.maxLength ?? variable.default.length) > prop.maxLength)
        warnings.push(`${where} : la variable « ${id} » accepte ${variable.maxLength ?? variable.default.length} caractères, le bloc ${manifest.id} en affiche ${prop.maxLength} pour « ${key} » ; une valeur plus longue débordera.`);
    }
  };

  const still = format.frames ?? null;
  if (still !== null) {
    if (storyboard.scenes.length !== still)
      errors.push(still === 1 ? "Une image n'a qu'une scène." : `Ce carrousel a ${still} slides : écris exactement ${still} scènes, une par slide.`);
    if (storyboard.audio.voice || storyboard.audio.music) errors.push("Une image fixe n'a pas de son : audio vaut { voice: false, music: null }.");
    if (storyboard.overlays.length) errors.push("Une image fixe n'a pas de calque : overlays est une liste vide.");
  }

  let custom = 0;
  let shots = 0;
  /** A generated shot: a realistic création's only, shown by a video block, from a supplied image if any. */
  const checkShot = (where: string, scene: StoryboardScene, manifest: BlockManifest | undefined) => {
    if (!format.realistic) {
      errors.push(`${where} : un plan généré (shot) n'existe que dans une vidéo réaliste, retire-le.`);
      return;
    }
    const blocks = manifests.filter((candidate) => candidate.kind === "scene" && videoProp(candidate)).map((candidate) => candidate.id);
    if (!manifest || !videoProp(manifest)) errors.push(`${where} : un plan généré se montre dans un bloc vidéo (${blocks.join(", ") || "aucun"}), pas dans ${scene.block}.`);
    const reference = scene.shot?.reference;
    if (reference && !(isAssetPath(reference) && IMAGE_EXTENSIONS.test(reference)))
      errors.push(`${where} : shot.reference doit être une image fournie (assets/uploads/…), ou être retiré.`);
  };
  for (const scene of storyboard.scenes) {
    const where = `scène ${scene.id}`;
    if (seen.has(scene.id)) errors.push(`${where} : id en double.`);
    seen.add(scene.id);
    if (scene.shot) {
      shots++;
      checkShot(where, scene, byId.get(scene.block));
    }
    if (scene.block === CUSTOM_BLOCK) {
      custom++;
      if (still !== null) errors.push(`${where} : pas de scène custom dans une image ou un carrousel, choisis un bloc du catalogue.`);
      const description = scene.props.description?.trim() ?? "";
      if (!description) errors.push(`${where} : une scène custom décrit ce qu'elle montre dans props.description.`);
      if (description.length > CUSTOM_DESCRIPTION_MAX)
        errors.push(`${where} : props.description fait ${description.length} caractères, ${CUSTOM_DESCRIPTION_MAX} au plus.`);
      const extra = Object.keys(scene.props).filter((key) => key !== "description");
      if (extra.length) errors.push(`${where} : une scène custom n'a que props.description (en trop : ${extra.join(", ")}).`);
      if (Object.keys(scene.variables).length) errors.push(`${where} : une scène custom ne porte pas de variable, lie-les aux scènes de blocs.`);
      continue;
    }
    const manifest = byId.get(scene.block);
    if (!manifest || manifest.kind !== "scene") {
      const why = manifest ? `« ${scene.block} » est un calque, à placer dans overlays` : `bloc inconnu « ${scene.block} »`;
      errors.push(`${where} : ${why}. Blocs de scène : ${[...ofKind("scene"), CUSTOM_BLOCK].join(", ")}.`);
      continue;
    }
    if (still === null && (scene.duration < manifest.duration.min || scene.duration > manifest.duration.max))
      errors.push(`${where} : durée ${scene.duration} s hors des bornes du bloc ${manifest.id} (${manifest.duration.min} à ${manifest.duration.max} s).`);
    checkBlock(where, manifest, scene.props);
    checkBindings(where, manifest, scene);
  }
  const contract = format.variables ?? [];
  const bound = new Set(storyboard.scenes.flatMap((scene) => Object.values(scene.variables)));
  for (const variable of contract)
    if (!bound.has(variable.id))
      errors.push(`La variable « ${variable.id} » (${variable.label}) n'est montrée par aucune scène : lie-la à une prop dans scenes[].variables.`);
  if (custom > MAX_CUSTOM_SCENES) errors.push(`${custom} scènes custom : ${MAX_CUSTOM_SCENES} au plus, utilise les blocs du catalogue pour les autres.`);
  if (shots > MAX_SHOTS) errors.push(`${shots} plans générés : ${MAX_SHOTS} au plus. Montre le reste avec des blocs graphiques ou les fichiers fournis.`);
  if (shots > 0 && !storyboard.style?.trim())
    errors.push("style : décris en anglais l'image commune à tous les plans (ex. « cinematic, 35mm, shallow depth of field, warm morning light »).");

  const order = new Map(storyboard.scenes.map((scene, index) => [scene.id, index]));
  const overlayIds = new Set<string>();
  for (const overlay of storyboard.overlays) {
    const where = `calque ${overlay.id}`;
    if (overlayIds.has(overlay.id)) errors.push(`${where} : id en double.`);
    overlayIds.add(overlay.id);
    const manifest = byId.get(overlay.block);
    if (!manifest || manifest.kind !== "overlay") {
      const why = manifest ? `« ${overlay.block} » est un bloc de scène, à placer dans scenes` : `bloc inconnu « ${overlay.block} »`;
      errors.push(`${where} : ${why}. Calques : ${ofKind("overlay").join(", ") || "aucun"}.`);
      continue;
    }
    const from = order.get(overlay.from);
    const to = order.get(overlay.to);
    if (from === undefined || to === undefined) errors.push(`${where} : from et to doivent être des ids de scène (${[...order.keys()].join(", ")}).`);
    else if (from > to) errors.push(`${where} : la scène from (${overlay.from}) vient après la scène to (${overlay.to}).`);
    else if (manifest.onlyOver) {
      const under = storyboard.scenes.slice(from, to + 1).filter((scene) => !manifest.onlyOver!.includes(scene.block));
      if (under.length)
        errors.push(
          `${where} : ${manifest.id} ne se pose que sur ${manifest.onlyOver.join(", ")} (${under.map((scene) => `${scene.id} est un ${scene.block}`).join(", ")}).`,
        );
    }
    checkBlock(where, manifest, overlay.props);
  }

  if (storyboard.scenes[0]?.transition !== "cut" && storyboard.scenes.length > 0)
    warnings.push("La première scène n'a rien avant elle : sa transition est ignorée.");
  const target = still === null ? format.durationSeconds : null;
  if (target) {
    const total = storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0);
    if (total > target * 1.25 || total < target * 0.6)
      errors.push(`Durée totale ${total.toFixed(1)} s, loin des ${target} s demandées : vise entre ${(target * 0.8).toFixed(0)} et ${(target * 1.1).toFixed(0)} s.`);
  }
  return { errors, warnings };
}

/** Parses a model's answer: JSON (fenced or not), then schema, then `validateStoryboard`. */
export function parseStoryboard(
  text: string,
  manifests: readonly BlockManifest[],
  format: StoryboardFormat,
): { storyboard: Storyboard | null } & StoryboardCheck {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    return { storyboard: null, errors: [`Réponse qui n'est pas du JSON valide : ${error instanceof Error ? error.message : String(error)}`], warnings: [] };
  }
  const parsed = storyboardSchema.safeParse(json);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => `${issue.path.join(".") || "racine"} : ${issue.message}`);
    return { storyboard: null, errors, warnings: [] };
  }
  const storyboard = applyShots(applyContract(parsed.data, format.variables), manifests);
  const check = validateStoryboard(storyboard, manifests, format);
  return { storyboard: check.errors.length ? null : storyboard, ...check };
}

/** A generated shot fills its block's video prop: the model never writes that path. */
export function applyShots(storyboard: Storyboard, manifests: readonly BlockManifest[]): Storyboard {
  if (!storyboard.scenes.some((scene) => scene.shot)) return storyboard;
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  return {
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => {
      const manifest = byId.get(scene.block);
      const prop = scene.shot && manifest ? videoProp(manifest) : null;
      return prop ? { ...scene, props: { ...scene.props, [prop]: shotVideoPath(scene.id) } } : scene;
    }),
  };
}

/** A prop bound to a variable shows the variable's default: the contract wins over what the model wrote. */
export function applyContract(storyboard: Storyboard, variables: readonly CompositionVariable[] | null | undefined): Storyboard {
  if (!variables?.length) return storyboard;
  const byId = new Map(variables.map((variable) => [variable.id, variable]));
  return {
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => {
      const props = { ...scene.props };
      for (const [key, id] of Object.entries(scene.variables)) {
        const variable = byId.get(id);
        if (variable?.type === "string") props[key] = variable.default;
      }
      return { ...scene, props };
    }),
  };
}

/**
 * JSON schema handed to the model (`response_format`). Loose on props, whose rules depend on the block: the zod
 * schema and `validateStoryboard` have the last word.
 */
export function storyboardJsonSchema(manifests: readonly BlockManifest[], { realistic = false }: { realistic?: boolean } = {}): Record<string, unknown> {
  const props = { type: "object", additionalProperties: { type: "string" } };
  const shot = {
    type: ["object", "null"],
    additionalProperties: false,
    required: ["prompt", "camera", "audio"],
    properties: { prompt: { type: "string" }, camera: { type: "string" }, reference: { type: "string" }, audio: { type: "boolean" } },
  };
  const sceneBlocks = manifests.filter((manifest) => manifest.kind === "scene" && (realistic || !videoProp(manifest))).map((manifest) => manifest.id);
  return {
    type: "object",
    additionalProperties: false,
    required: ["version", "title", "audio", "scenes", "overlays", ...(realistic ? ["style"] : [])],
    properties: {
      version: { type: "integer", enum: [1] },
      ...(realistic ? { style: { type: "string" } } : {}),
      title: { type: "string" },
      audio: {
        type: "object",
        additionalProperties: false,
        required: ["voice", "music"],
        properties: { voice: { type: "boolean" }, music: { type: ["string", "null"] } },
      },
      scenes: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "title", "block", "duration", "props", "voiceover", "transition"],
          properties: {
            id: { type: "string", pattern: "^s[0-9]{1,2}$" },
            title: { type: "string" },
            block: { type: "string", enum: [...sceneBlocks, CUSTOM_BLOCK] },
            duration: { type: "number" },
            props,
            voiceover: { type: "string" },
            transition: { type: "string", enum: [...TRANSITIONS] },
            variables: { type: "object", additionalProperties: { type: "string" } },
            ...(realistic ? { shot } : {}),
          },
        },
      },
      overlays: {
        type: "array",
        maxItems: 8,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "block", "from", "to", "props"],
          properties: {
            id: { type: "string", pattern: "^o[0-9]{1,2}$" },
            block: { type: "string", enum: manifests.filter((manifest) => manifest.kind === "overlay").map((manifest) => manifest.id) },
            from: { type: "string", pattern: "^s[0-9]{1,2}$" },
            to: { type: "string", pattern: "^s[0-9]{1,2}$" },
            props,
          },
        },
      },
    },
  };
}

/** The catalogue as the model reads it: the scene blocks that fit the frame, the custom scene, then the overlays. */
export function blocksCatalog(manifests: readonly BlockManifest[], format: StoryboardFormat): string {
  const aspect = aspectOf(format.width, format.height);
  const still = (format.frames ?? null) !== null;
  // A still has no time for an agent's animated scene nor for overlays.
  // Only a realistic video has videos to show: generated shots and supplied footage.
  const fitting = manifests.filter(
    (manifest) =>
      (!aspect || !manifest.aspects || manifest.aspects.includes(aspect)) && !(still && manifest.kind === "overlay") && (format.realistic || !videoProp(manifest)),
  );
  const custom = [
    `### ${CUSTOM_BLOCK} — Scène sur mesure`,
    "Une scène qu'aucun bloc ne sait montrer (un schéma précis, une animation propre au produit), écrite à part par un agent : plus lente et plus chère.",
    `Quand l'utiliser : seulement si aucun bloc ne convient, ${MAX_CUSTOM_SCENES} au plus par vidéo.`,
    "Durée : libre, 30 s au plus",
    "Props :",
    `  - description (text, obligatoire, ${CUSTOM_DESCRIPTION_MAX} caractères max) : ce que la scène montre et comment elle bouge, avec les textes exacts à afficher et les couleurs.`,
  ].join("\n");
  const overlays = fitting.filter((manifest) => manifest.kind === "overlay");
  return [
    "## Blocs de scène (scenes[].block)",
    "",
    ...fitting.filter((manifest) => manifest.kind === "scene").map((manifest) => `${catalogEntry(manifest)}\n`),
    ...(still ? [] : [custom]),
    ...(overlays.length
      ? ["", "## Calques par-dessus les scènes (overlays[].block, de la scène from à la scène to)", "", overlays.map(catalogEntry).join("\n\n")]
      : []),
  ].join("\n");
}

function catalogEntry(manifest: BlockManifest): string {
  const props = Object.entries(manifest.props).map(([key, prop]) => {
    const rules = [
      prop.type,
      prop.required && prop.default === undefined ? "obligatoire" : "facultatif",
      prop.maxLength ? `${prop.maxLength} caractères max` : null,
      prop.options ? `valeurs : ${prop.options.join(" | ")}` : null,
      prop.default !== undefined ? `défaut : ${prop.default}` : null,
    ].filter(Boolean);
    return `  - ${key} (${rules.join(", ")}) : ${prop.label}`;
  });
  return [
    `### ${manifest.id} — ${manifest.name}`,
    manifest.description,
    `Quand l'utiliser : ${manifest.useWhen}`,
    manifest.kind === "overlay"
      ? "Durée : celle des scènes qu'il couvre"
      : `Durée : ${manifest.duration.min} à ${manifest.duration.max} s (${manifest.duration.default} s par défaut)`,
    ...(manifest.requires.includes("voice") ? ["Demande une voix off (audio.voice à true)."] : []),
    ...(manifest.onlyOver ? [`Ne se pose que sur les scènes ${manifest.onlyOver.join(", ")}.`] : []),
    "Props :",
    ...props,
    ...(manifest.example ? [`Exemple de props : ${JSON.stringify(manifest.example)}`] : []),
  ].join("\n");
}

/** `studio_audio:` of STORYBOARD.md, read by the runner to skip the media step. */
export function studioAudio(storyboard: Storyboard): "voix+musique" | "voix" | "musique" | "aucun" {
  const { voice, music } = storyboard.audio;
  if (voice && music) return "voix+musique";
  if (voice) return "voix";
  if (music) return "musique";
  return "aucun";
}

/** SCRIPT.md in the shape `scripts/audio.mjs` reads: a `## … (Frame N)` heading per scene, the text indented. */
export function renderScriptMd(storyboard: Storyboard): string {
  const parts = [`# Script — ${storyboard.title}`, ""];
  storyboard.scenes.forEach((scene, index) => {
    parts.push(`## ${scene.title} (Frame ${index + 1})`, "");
    if (scene.voiceover.trim()) parts.push(`    ${scene.voiceover.trim().replace(/\s*\n\s*/g, " ")}`, "");
    else parts.push("_(pas de voix)_", "");
  });
  return parts.join("\n");
}

const cell = (value: string) => value.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

/** STORYBOARD.md: a view of STORYBOARD.json for the review, with the frontmatter the studio reads. */
export function renderStoryboardMd(storyboard: Storyboard, manifests: readonly BlockManifest[], warnings: readonly string[] = []): string {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const total = storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const lines = [
    "---",
    `title: ${JSON.stringify(storyboard.title)}`,
    "engine: blocks",
    `studio_audio: ${studioAudio(storyboard)}`,
    "---",
    "",
    `# ${storyboard.title}`,
    "",
    `${storyboard.scenes.length} scènes, environ ${total.toFixed(1)} s. Source : \`STORYBOARD.json\` (ce fichier est généré).`,
    "",
    `Voix off : ${storyboard.audio.voice ? "oui" : "non"} · Musique : ${storyboard.audio.music ? cell(storyboard.audio.music) : "aucune"}`,
    ...(storyboard.style ? ["", `Style des plans générés : ${cell(storyboard.style)}`] : []),
    "",
    "| # | Scène | Bloc | Durée | Contenu | Voix off |",
    "| --- | --- | --- | --- | --- | --- |",
    ...storyboard.scenes.map((scene, index) => {
      const content = [
        ...(scene.shot ? [`plan généré : ${scene.shot.prompt}${scene.shot.camera ? ` (${scene.shot.camera})` : ""}`] : []),
        ...Object.entries(scene.props).map(([key, value]) => `${key} : ${value}`),
      ].join(" · ");
      return `| ${index + 1} | ${cell(scene.title)} | ${blockName(byId, scene.block)} | ${scene.duration} s | ${cell(content)} | ${cell(scene.voiceover) || "—"} |`;
    }),
  ];
  if (storyboard.overlays.length)
    lines.push(
      "",
      "## Calques par-dessus",
      "",
      "| Calque | Bloc | Scènes | Contenu |",
      "| --- | --- | --- | --- |",
      ...storyboard.overlays.map((overlay) => {
        const content = Object.entries(overlay.props)
          .map(([key, value]) => `${key} : ${value}`)
          .join(" · ");
        return `| ${overlay.id} | ${blockName(byId, overlay.block)} | ${overlay.from} → ${overlay.to} | ${cell(content) || "—"} |`;
      }),
    );
  if (warnings.length) lines.push("", "## Points d'attention", "", ...warnings.map((warning) => `- ${warning}`));
  return `${lines.join("\n")}\n`;
}

const blockName = (byId: ReadonlyMap<string, BlockManifest>, id: string) => (id === CUSTOM_BLOCK ? "Scène sur mesure" : (byId.get(id)?.name ?? id));

/** storyboard.html: the scenes as a grid of cards, for the review. */
/**
 * The storyboard's review page. `frames` gives a scene its image (a path relative to the video folder, rendered at
 * the middle of the scene): the page then shows the frames first and folds each scene's settings away.
 */
export function renderStoryboardHtml(storyboard: Storyboard, manifests: readonly BlockManifest[], frames: Readonly<Record<string, string>> = {}): string {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const cards = storyboard.scenes
    .map((scene, index) => {
      const entries = Object.entries(scene.props)
        .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`)
        .join("");
      const frame = frames[scene.id];
      const props = frame ? `<details><summary>Réglages</summary><dl>${entries}</dl></details>` : `<dl>${entries}</dl>`;
      const image = frame ? `<img class="frame" src="${escapeHtml(frame)}" alt="${escapeHtml(`Scène ${index + 1} : ${scene.title}`)}">` : "";
      const shot = scene.shot
        ? `<p class="shot"><strong>Plan généré</strong> ${escapeHtml(scene.shot.prompt)}${scene.shot.camera ? ` <em>${escapeHtml(scene.shot.camera)}</em>` : ""}</p>`
        : "";
      return `<article>${image}<header><span>${index + 1}</span><h2>${escapeHtml(scene.title)}</h2><em>${scene.duration} s</em></header><p class="block">${escapeHtml(blockName(byId, scene.block))}</p>${shot}${props}${scene.voiceover ? `<blockquote>${escapeHtml(scene.voiceover)}</blockquote>` : ""}</article>`;
    })
    .concat(
      storyboard.overlays.map((overlay) => {
        const props = Object.entries(overlay.props)
          .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`)
          .join("");
        return `<article class="overlay"><header><span>${escapeHtml(overlay.id)}</span><h2>${escapeHtml(blockName(byId, overlay.block))}</h2><em>${escapeHtml(`${overlay.from} → ${overlay.to}`)}</em></header><p class="block">Calque par-dessus les scènes</p><dl>${props}</dl></article>`;
      }),
    )
    .join("\n");
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(storyboard.title)}</title>
<style>
body{margin:0;padding:24px;font:15px/1.5 system-ui,sans-serif;background:#f6f5f2;color:#1c1b19}
h1{font-size:22px;margin:0 0 16px}
main{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}
article{background:#fff;border:1px solid #e3e0da;border-radius:10px;padding:16px}
header{display:flex;gap:8px;align-items:baseline}header span{font-weight:700;color:#8a857c}header h2{font-size:16px;margin:0;flex:1}
.block{margin:6px 0;color:#6b665e;font-size:13px}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:8px 0}dt{color:#8a857c;font-size:13px}dd{margin:0}
blockquote{margin:8px 0 0;padding-left:10px;border-left:3px solid #d9d4ca;color:#4a463f}
.overlay{border-style:dashed}
.shot{margin:6px 0;padding:8px;border-radius:6px;background:#f1eee8;font-size:13px}.style{margin:-8px 0 16px;color:#6b665e}
.frame{display:block;width:100%;height:auto;margin:-4px 0 12px;border-radius:6px;border:1px solid #e3e0da;background:#ece9e3}
details{margin:8px 0}summary{cursor:pointer;color:#8a857c;font-size:13px}
</style></head>
<body><h1>${escapeHtml(storyboard.title)}</h1>${storyboard.style ? `<p class="style">Style des plans : ${escapeHtml(storyboard.style)}</p>` : ""}<main>
${cards}
</main></body></html>
`;
}

/** Word-level timings written by `scripts/audio.mjs` (`audio_meta.json`), the parts the assembler reads. */
export type AudioMeta = {
  bgm?: { path: string; volume?: number; duration_s?: number };
  voices?: { frame: number; path: string; duration_s: number; words?: { text: string; start: number; end: number }[] }[];
};

/** A sound placed on the root timeline, and as `audio_meta.json` records it in `sfx`. */
export type PlacedSound = { id: string; scene: string; path: string; start: number; duration_s: number; volume: number };

/** A spoken word, in seconds from the start of the overlay that shows it (`{{@words}}`). */
export type BlockWord = { text: string; start: number; end: number };

export type LoadedBlock = { manifest: BlockManifest; html: string };

export type AssembledVideo = {
  /** Root composition, `index.html`. */
  indexHtml: string;
  /** Scene and overlay sub-compositions, keyed by their path in the création's folder. */
  files: Record<string, string>;
  /** Start and length of each scene, after the voice has stretched it. */
  timings: { id: string; start: number; duration: number }[];
  /** The sound effects on the root timeline (`sfx` of `assembleVideo`), kept within the video. */
  sfx: PlacedSound[];
  /** Length of each scene's sub-composition: its own, plus the transition into the next scene. */
  slots: Record<string, number>;
  /** Pixels each scene keeps free of text at the bottom, under the captions. */
  safeBottoms: Record<string, number>;
  duration: number;
};

/** Where the agent writes a custom scene: outside `compositions/scenes/`, which every build regenerates. */
export const customScenePath = (sceneId: string) => `compositions/custom/${sceneId}.html`;
export const sceneCompositionId = (sceneId: string) => `scene-${sceneId}`;

/** Height of the bottom band an overlay with `safeArea: "bottom"` takes: more in portrait, above the apps' buttons. */
export function safeBottomPixels(width: number, height: number): number {
  return Math.round(height * (height > width ? 0.3 : 0.2));
}

const r3 = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Fills a block template: `{{prop}}` gets the scene's escaped value (or the prop's default), `{{@id}}` the
 * composition id, `{{@duration}}`, `{{@width}}` and `{{@height}}` the slot, `{{@safeBottom}}` the pixels to keep
 * free of text at the bottom (0 without captions), `{{@words}}` the spoken words it covers as a JSON array
 * (`BlockWord`), `{{@videoAudio}}` the sound attribute of a `<video>` (`muted`, or `data-has-audio="true"` for a
 * shot that keeps its sound). An unknown placeholder is a block authoring error.
 */
export function fillBlock(
  block: LoadedBlock,
  values: Record<string, string>,
  slot: { id: string; duration: number; width: number; height: number; safeBottom?: number; words?: readonly BlockWord[]; videoAudio?: boolean },
  variables: Readonly<Record<string, string>> = {},
): string {
  return bindVariables(block, variables).replace(/\{\{\s*(@?[a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g, (_, key: string) => {
    if (key === "@id") return slot.id;
    if (key === "@duration") return String(r3(slot.duration));
    if (key === "@width") return String(slot.width);
    if (key === "@height") return String(slot.height);
    if (key === "@safeBottom") return String(slot.safeBottom ?? 0);
    // A video keeps its sound only when the storyboard says so: silent footage is muted.
    if (key === "@videoAudio") return slot.videoAudio ? 'data-has-audio="true"' : "muted";
    // Inside a <script>: `<` escaped so a word can never close it.
    if (key === "@words") return JSON.stringify(slot.words ?? []).replace(/</g, "\\u003c");
    const prop = block.manifest.props[key];
    if (!prop) throw new Error(`bloc ${block.manifest.id} : placeholder inconnu {{${key}}}`);
    const value = values[key]?.trim() ? values[key] : (prop.default ?? "");
    return escapeHtml(value);
  });
}

/**
 * Marks the element of each bound prop for the HyperFrames runtime: `data-var-text` on the element whose whole text
 * is `{{prop}}`, `data-var-src` next to `src="{{prop}}"`. The filled value stays the fallback. A prop the template
 * cannot find that way is a block authoring error.
 */
function bindVariables(block: LoadedBlock, variables: Readonly<Record<string, string>>): string {
  let html = block.html;
  for (const [key, id] of Object.entries(variables)) {
    const prop = block.manifest.props[key];
    const before = html;
    if (prop?.type === "text")
      html = html.replace(new RegExp(`(<([a-z0-9]+)\\b[^>]*?)(\\s*/?>)\\s*\\{\\{\\s*${key}\\s*\\}\\}\\s*(</\\2>)`), `$1 data-var-text="${id}"$3{{${key}}}$4`);
    if (prop?.type === "image") html = html.replace(new RegExp(`src="\\{\\{\\s*${key}\\s*\\}\\}"`), `src="{{${key}}}" data-var-src="${id}"`);
    if (html === before) throw new Error(`bloc ${block.manifest.id} : la prop ${key} ne peut pas porter la variable ${id}`);
  }
  return html;
}

/**
 * Builds the video from a validated storyboard: one sub-composition per scene (`compositions/scenes/<id>.html`,
 * the block filled with its values, so every text stays plain text in the editor), the overlays above them
 * (`compositions/overlays/<id>.html`), the voice of each scene at its start, the music bed under all of it, and the
 * transitions on the root timeline. A scene lasts at least as long as its voice. A custom scene is not built here:
 * the root points at `customScenePath`, written by an agent.
 */
/** Start and length of each scene: at least its voice, plus a short tail. */
export function sceneTimings(storyboard: Storyboard, audio?: AudioMeta | null): AssembledVideo["timings"] {
  const voices = new Map((audio?.voices ?? []).map((voice) => [voice.frame, voice]));
  const timings: AssembledVideo["timings"] = [];
  let cursor = 0;
  storyboard.scenes.forEach((scene, index) => {
    const voice = voices.get(index + 1);
    const duration = r3(Math.max(scene.duration, voice ? voice.duration_s + VOICE_TAIL_SECONDS : 0));
    timings.push({ id: scene.id, start: r3(cursor), duration });
    cursor += duration;
  });
  return timings;
}

/** A moment of the video that calls for a sound, from a block's `sfx`: the sound is chosen among `sounds`. */
export type SoundMoment = { scene: string; sounds: string[]; moment: number; span: number | null; voice: boolean };

/**
 * The moments of the video's blocks that call for a sound, in seconds from its start, with the scene times
 * `assembleVideo` gives them (a scene's block runs over its slot: its length plus the transition into the next).
 */
export function soundCues({ storyboard, blocks, audio }: { storyboard: Storyboard; blocks: ReadonlyMap<string, LoadedBlock>; audio?: AudioMeta | null }): SoundMoment[] {
  const timings = sceneTimings(storyboard, audio);
  const voiced = new Set((audio?.voices ?? []).map((voice) => voice.frame));
  const moments: SoundMoment[] = [];
  storyboard.scenes.forEach((scene, index) => {
    const cues = blocks.get(scene.block)?.manifest.sfx ?? [];
    const next = storyboard.scenes[index + 1];
    const slot = timings[index].duration + (next && next.transition !== "cut" ? TRANSITION_SECONDS : 0);
    const voice = voiced.has(index + 1);
    for (const cue of cues) {
      if (cue.numberProp && !/^\d+([.,]\d+)?$/.test((scene.props[cue.numberProp] ?? "").replace(/[\s\u00a0\u202f]/g, ""))) continue;
      const span = cue.span ? Math.min(cue.span.max, slot * cue.span.share) : null;
      if (!cue.each) {
        moments.push({ scene: scene.id, sounds: cue.sounds, moment: r3(timings[index].start + cue.at), span, voice });
        continue;
      }
      const count = cue.each.props.filter((prop) => (scene.props[prop] ?? "").trim()).length;
      const step = Math.min(cue.each.stepMax, (slot * cue.each.stepShare) / Math.max(1, count));
      for (let i = 0; i < count; i++) {
        const sound = cue.sounds[Math.min(i, cue.sounds.length - 1)];
        moments.push({ scene: scene.id, sounds: [sound], moment: r3(timings[index].start + cue.at + i * step), span, voice });
      }
    }
  });
  return moments;
}

export function assembleVideo({
  storyboard,
  blocks,
  width,
  height,
  audio,
  sfx = [],
  variables,
  gsapSrc = "https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js",
}: {
  storyboard: Storyboard;
  blocks: ReadonlyMap<string, LoadedBlock>;
  width: number;
  height: number;
  audio?: AudioMeta | null;
  /** Sound effects already placed (`soundCues`, then the library): only those within the video are kept. */
  sfx?: readonly PlacedSound[];
  /** A template's contract, declared on the root `<html>` as the composition's variables. */
  variables?: readonly CompositionVariable[] | null;
  gsapSrc?: string;
}): AssembledVideo {
  const voices = new Map((audio?.voices ?? []).map((voice) => [voice.frame, voice]));
  const files: Record<string, string> = {};
  const slots: Record<string, number> = {};
  const safeBottoms: Record<string, number> = {};
  const timings = sceneTimings(storyboard, audio);
  const total = r3(timings.reduce((sum, timing) => sum + timing.duration, 0));

  const order = new Map(storyboard.scenes.map((scene, index) => [scene.id, index]));
  const span = (overlay: StoryboardOverlay) => [order.get(overlay.from) ?? 0, order.get(overlay.to) ?? -1] as const;
  // The scenes (and other overlays) under a bottom band keep their text above it.
  const bands = storyboard.overlays.filter((overlay) => blocks.get(overlay.block)?.manifest.safeArea === "bottom");
  const reserve = safeBottomPixels(width, height);
  const safeFor = (from: number, to: number, self?: StoryboardOverlay) =>
    bands.some((band) => band !== self && span(band)[0] <= to && span(band)[1] >= from) ? reserve : 0;

  const clips: string[] = [];
  const tweens: string[] = [];
  const half = TRANSITION_SECONDS / 2;
  storyboard.scenes.forEach((scene, index) => {
    const timing = timings[index];
    const next = storyboard.scenes[index + 1];
    const overlap = next && next.transition !== "cut" ? TRANSITION_SECONDS : 0;
    const slotDuration = r3(timing.duration + overlap);
    slots[scene.id] = slotDuration;
    safeBottoms[scene.id] = safeFor(index, index);
    const compId = sceneCompositionId(scene.id);
    let path = customScenePath(scene.id);
    if (scene.block !== CUSTOM_BLOCK) {
      const block = blocks.get(scene.block);
      if (!block) throw new Error(`scène ${scene.id} : bloc ${scene.block} introuvable`);
      path = `compositions/scenes/${scene.id}.html`;
      files[path] = fillBlock(
        block,
        scene.props,
        { id: compId, duration: slotDuration, width, height, safeBottom: safeBottoms[scene.id], videoAudio: scene.shot?.audio ?? false },
        scene.variables,
      );
    }
    clips.push(
      `      <div id="el-${scene.id}" class="clip scene" data-composition-id="${compId}" data-composition-src="${path}" data-start="${timing.start}" data-duration="${slotDuration}" data-track-index="${index % 2}" data-width="${width}" data-height="${height}" data-label="${escapeHtml(`${index + 1}. ${scene.title}`)}"></div>`,
    );
    const voice = voices.get(index + 1);
    if (voice)
      clips.push(
        `      <audio id="el-${scene.id}-voice" src="${escapeHtml(voice.path)}" data-start="${timing.start}" data-duration="${r3(voice.duration_s)}" data-track-index="10" data-volume="1"></audio>`,
      );

    if (index === 0 || scene.transition === "cut") return;
    const previous = `#el-${storyboard.scenes[index - 1].id}`;
    const current = `#el-${scene.id}`;
    // A dip: the previous scene is gone before this one shows, so their texts never stack (check's content_overlap).
    if (scene.transition === "fade") {
      tweens.push(`tl.to("${previous}", { opacity: 0, duration: ${half}, ease: "power2.in" }, ${timing.start});`);
      tweens.push(`tl.fromTo("${current}", { opacity: 0 }, { opacity: 1, duration: ${half}, ease: "power2.out" }, ${r3(timing.start + half)});`);
    }
    if (scene.transition === "slide-up") {
      tweens.push(`tl.to("${previous}", { y: -${height}, duration: ${TRANSITION_SECONDS}, ease: "power3.inOut" }, ${timing.start});`);
      tweens.push(`tl.fromTo("${current}", { y: ${height} }, { y: 0, duration: ${TRANSITION_SECONDS}, ease: "power3.inOut" }, ${timing.start});`);
    }
  });

  storyboard.overlays.forEach((overlay, index) => {
    const block = blocks.get(overlay.block);
    if (!block) throw new Error(`calque ${overlay.id} : bloc ${overlay.block} introuvable`);
    const from = order.get(overlay.from);
    const to = order.get(overlay.to);
    if (from === undefined || to === undefined) throw new Error(`calque ${overlay.id} : scènes ${overlay.from} → ${overlay.to} introuvables`);
    const start = timings[from].start;
    const duration = r3(timings[to].start + timings[to].duration - start);
    const words: BlockWord[] = [];
    for (let scene = from; scene <= to; scene++) {
      const offset = timings[scene].start - start;
      for (const word of voices.get(scene + 1)?.words ?? [])
        words.push({ text: word.text, start: r3(word.start + offset), end: r3(word.end + offset) });
    }
    const compId = `overlay-${overlay.id}`;
    const path = `compositions/overlays/${overlay.id}.html`;
    files[path] = fillBlock(block, overlay.props, { id: compId, duration, width, height, safeBottom: safeFor(from, to, overlay), words });
    clips.push(
      `      <div id="el-${overlay.id}" class="clip overlay" data-composition-id="${compId}" data-composition-src="${path}" data-start="${start}" data-duration="${duration}" data-track-index="${20 + index}" data-width="${width}" data-height="${height}" data-label="${escapeHtml(block.manifest.name)}"></div>`,
    );
  });

  // Three tracks, so that two sounds close together never sit on the same one.
  const sounds = sfx
    .filter((sound) => sound.start < total)
    .map((sound) => ({ ...sound, start: r3(Math.max(0, sound.start)), duration_s: r3(Math.min(sound.duration_s, total - Math.max(0, sound.start))) }));
  sounds.forEach((sound, index) =>
    clips.push(
      `      <audio id="el-sfx-${index + 1}" src="${escapeHtml(sound.path)}" data-start="${sound.start}" data-duration="${sound.duration_s}" data-track-index="${12 + (index % 3)}" data-volume="${sound.volume}"></audio>`,
    ),
  );

  if (audio?.bgm)
    clips.push(
      `      <audio id="el-bgm" src="${escapeHtml(audio.bgm.path)}" data-start="0" data-duration="${total}" data-track-index="11" data-volume="${audio.bgm.volume ?? 0.18}" data-fade-out="1.5"></audio>`,
    );

  const declared = variables?.length
    ? ` data-composition-variables='${JSON.stringify(variables).replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'`
    : "";
  const indexHtml = `<!doctype html>
<html lang="fr"${declared}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <script src="${gsapSrc}"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
      .scene, .overlay { position: absolute; inset: 0; width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <!-- Assemblé par le moteur blocs depuis STORYBOARD.json : régénéré à chaque build. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${width}" data-height="${height}">
${clips.join("\n")}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
${tweens.map((tween) => `      ${tween}`).join("\n")}
      tl.to({}, { duration: ${total} }, 0);
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
  return { indexHtml, files, timings, slots, safeBottoms, duration: total, sfx: sounds };
}

/**
 * Scopes a block's CSS to one slide: `#root` becomes the slide's block root, every other selector is prefixed with
 * it, inside `@media` too. Enough for the shipped blocks' plain rules; comments are dropped.
 */
export function scopeCss(css: string, scope: string): string {
  const scoped = (selectors: string) =>
    selectors
      .split(",")
      .map((selector) => selector.trim())
      .map((selector) => (selector.startsWith("#root") ? `#${scope}${selector.slice(5)}` : `#${scope} ${selector}`))
      .join(", ");
  const rules = (text: string): string => {
    let out = "";
    let index = 0;
    while (index < text.length) {
      const open = text.indexOf("{", index);
      if (open === -1) break;
      const head = text.slice(index, open).trim();
      // The matching brace, nested blocks included.
      let depth = 1;
      let close = open + 1;
      for (; close < text.length && depth > 0; close++) {
        if (text[close] === "{") depth++;
        if (text[close] === "}") depth--;
      }
      const body = text.slice(open + 1, close - 1);
      out += head.startsWith("@") ? `${head} {\n${rules(body)}}\n` : `${scoped(head)} {${body}}\n`;
      index = close;
    }
    return out;
  };
  return rules(css.replace(/\/\*[\s\S]*?\*\//g, ""));
}

/** Seconds into its timeline a block shows on a still: its entrance is over, its slow drifts are under way. */
const STILL_SETTLE = 0.8;

/**
 * Builds a carousel (one slide per scene, slide `i` from `i` to `i + 1`, captured at `i + 0.5`) or an image (one
 * slide) with every block inline in `index.html`, so the canvas editor edits its layers: the block's CSS scoped to
 * its slide, its script run once to its settled state (a still shows one instant, nothing animates).
 */
export function assembleStills({
  storyboard,
  blocks,
  width,
  height,
  variables,
  gsapSrc = "https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js",
}: {
  storyboard: Storyboard;
  blocks: ReadonlyMap<string, LoadedBlock>;
  width: number;
  height: number;
  variables?: readonly CompositionVariable[] | null;
  gsapSrc?: string;
}): AssembledVideo {
  const slides = storyboard.scenes.map((scene, index) => {
    const block = blocks.get(scene.block);
    if (!block) throw new Error(`slide ${scene.id} : bloc ${scene.block} introuvable`);
    const id = sceneCompositionId(scene.id);
    const duration = block.manifest.duration.default;
    const filled = fillBlock(block, scene.props, { id, duration, width, height }, scene.variables);
    const template = /<template>([\s\S]*)<\/template>/.exec(filled)?.[1] ?? filled;
    const css = [...template.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join("\n");
    const settle = r3(duration * STILL_SETTLE);
    // The block's timeline is not registered: it is set once to its settled state, from the root's script (which
    // registers `main`). One line per block, so a carousel of many slides stays a short file (comment lines dropped).
    const register = new RegExp(`window\\.__timelines\\["${id}"\\]\\s*=\\s*(\\w+);`);
    const scripts = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => {
      if (!register.test(match[1])) throw new Error(`bloc ${block.manifest.id} : timeline window.__timelines["{{@id}}"] introuvable`);
      return match[1]
        .replace(register, `$1.time(${settle});`)
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("//"))
        .join(" ");
    });
    // The block's root is the slide's content: no composition of its own, the slide is the clip.
    const body = template
      .replace(/<style>[\s\S]*?<\/style>/g, "")
      .replace(/<script>[\s\S]*?<\/script>/g, "")
      .replace(/<div id="root"([^>]*)>/, (_, attrs: string) => `<div id="${id}"${attrs.replace(/\s+data-(composition-id|width|height)="[^"]*"/g, "")}>`)
      .trim();
    return {
      html: `      <section id="el-${scene.id}" class="clip slide" data-start="${index}" data-duration="1" data-track-index="${index}" data-label="${escapeHtml(`${index + 1}. ${scene.title}`)}">
        <style>
${scopeCss(css, id)}        </style>
        ${body}
      </section>`,
      script: scripts.join(" "),
    };
  });
  const total = storyboard.scenes.length;
  const timings = storyboard.scenes.map((scene, index) => ({ id: scene.id, start: index, duration: 1 }));
  const declared = variables?.length
    ? ` data-composition-variables='${JSON.stringify(variables).replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'`
    : "";
  const indexHtml = `<!doctype html>
<html lang="fr"${declared}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <script src="${gsapSrc}"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
      .slide { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; }
    </style>
  </head>
  <body>
    <!-- Assemblé par le moteur blocs depuis STORYBOARD.json : régénéré à chaque build. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${width}" data-height="${height}">
${slides.map((slide) => slide.html).join("\n")}
    </div>
    <script>
${slides.map((slide) => `      ${slide.script}`).join("\n")}
      const tl = gsap.timeline({ paused: true });
      tl.to({}, { duration: ${total} }, 0);
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
  return {
    indexHtml,
    files: {},
    timings,
    slots: Object.fromEntries(timings.map((timing) => [timing.id, 1])),
    safeBottoms: Object.fromEntries(timings.map((timing) => [timing.id, 0])),
    duration: total,
    // A still has no sound.
    sfx: [],
  };
}

/** Midpoint of each scene, for the contact sheet of the review. */
export function sceneMidpoints(timings: AssembledVideo["timings"]): number[] {
  return timings.map((timing) => r3(timing.start + timing.duration / 2));
}

/** Ce que dure l'essai, à peu près : assez pour juger le style, la voix et le rythme. */
export const TRIAL_SECONDS = 15;

/**
 * Le storyboard de l'essai : les premières scènes jusqu'à environ `target` secondes (la voix allonge les scènes, comme
 * au montage), avec les surimpressions qui commencent dans l'essai, coupées à sa dernière scène. Les voix restent
 * attachées à leur scène (`audio_meta.json` les numérote dans l'ordre). `whole` : la vidéo entière tient dans l'essai.
 */
export function trialStoryboard(storyboard: Storyboard, audio?: AudioMeta | null, target = TRIAL_SECONDS): { storyboard: Storyboard; duration: number; whole: boolean } {
  const timings = sceneTimings(storyboard, audio);
  let count = 0;
  let duration = 0;
  while (count < timings.length && duration < target) {
    duration += timings[count].duration;
    count += 1;
  }
  const scenes = storyboard.scenes.slice(0, Math.max(1, count));
  const kept = new Set(scenes.map((scene) => scene.id));
  const last = scenes.at(-1)!.id;
  const overlays = storyboard.overlays
    .filter((overlay) => kept.has(overlay.from))
    .map((overlay) => (kept.has(overlay.to) ? overlay : { ...overlay, to: last }));
  return { storyboard: { ...storyboard, scenes, overlays }, duration: r3(duration), whole: scenes.length === storyboard.scenes.length };
}
