import { z } from "zod";
import { resolvedAiSchema } from "./agents";

/**
 * La charte d'un client : ses couleurs, ses polices, sa voix, son logo et les règles à respecter. Elle s'ajoute au
 * contexte du client dans tout ce que Claude lit (brief, plan, composition), et la voix remplace celle des réglages.
 */
const HEX = /^#[0-9a-f]{6}$/i;

export const charterColorSchema = z.object({
  name: z.string().trim().min(1).max(40),
  hex: z.string().regex(HEX, "couleur au format #RRGGBB"),
  /** À quoi elle sert : dominante, accents, fond, texte… */
  role: z.string().trim().max(40).default(""),
});

export const charterFontSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Titres, textes, sous-titres… */
  usage: z.string().trim().max(60).default(""),
});

export const charterRuleSchema = z.object({
  id: z.string().min(1).max(40),
  text: z.string().trim().min(1).max(200),
  enabled: z.boolean().default(true),
  /** D'où vient la règle : saisie à la main, ou dite dans une création (son nom). */
  source: z.string().trim().max(120).default(""),
  at: z.string().max(40).default(""),
});

/** Une règle que Claude a repérée dans un retour sur une création : elle attend que la personne la retienne ou non. */
export const charterSuggestionSchema = z.object({
  id: z.string().min(1).max(40),
  text: z.string().trim().min(1).max(200),
  /** La création où elle a été dite, et son nom pour l'afficher. */
  creationId: z.string().max(40).default(""),
  source: z.string().trim().max(120).default(""),
  at: z.string().max(40).default(""),
});

export const charterSchema = z.object({
  colors: z.array(charterColorSchema).max(10).default([]),
  fonts: z.array(charterFontSchema).max(4).default([]),
  rules: z.array(charterRuleSchema).max(50).default([]),
  /** La voix off du client, pour un modèle de voix donné : elle ne vaut que si ce modèle est celui de la génération. */
  voice: z.object({ ttsModel: z.string().min(1), voice: z.string().min(1) }).nullable().default(null),
  /** Le fichier du logo, parmi les fichiers du client (copiés dans `assets/uploads/` de chaque création). */
  logo: z.string().trim().max(200).nullable().default(null),
  suggestions: z.array(charterSuggestionSchema).max(20).default([]),
});

export type CharterColor = z.infer<typeof charterColorSchema>;
export type CharterFont = z.infer<typeof charterFontSchema>;
export type CharterRule = z.infer<typeof charterRuleSchema>;
export type CharterSuggestion = z.infer<typeof charterSuggestionSchema>;
export type Charter = z.infer<typeof charterSchema>;

/** Une charte lue en base : une valeur ancienne ou abîmée devient une charte vide plutôt qu'une erreur. */
export function parseCharter(value: unknown): Charter {
  const parsed = charterSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : charterSchema.parse({});
}

export const isCharterEmpty = (charter: Charter) =>
  !charter.colors.length && !charter.fonts.length && !charter.rules.some((rule) => rule.enabled) && !charter.voice && !charter.logo;

/** La charte en texte, pour Claude : ajoutée au contexte du client. Vide si rien n'est renseigné. */
export function charterPrompt(charter: Charter): string {
  if (isCharterEmpty(charter)) return "";
  const lines = ["Charte du client (à respecter dans chaque création) :"];
  if (charter.colors.length)
    lines.push(`- Couleurs : ${charter.colors.map((c) => `${c.name} ${c.hex.toUpperCase()}${c.role ? ` (${c.role})` : ""}`).join(" ; ")}. N'en ajoute pas d'autres sans raison.`);
  if (charter.fonts.length) lines.push(`- Polices : ${charter.fonts.map((f) => `${f.name}${f.usage ? ` pour ${f.usage}` : ""}`).join(" ; ")}.`);
  if (charter.logo) lines.push(`- Logo : \`assets/uploads/${charter.logo}\`, à utiliser tel quel, jamais redessiné.`);
  const rules = charter.rules.filter((rule) => rule.enabled);
  if (rules.length) lines.push("- Règles :", ...rules.map((rule) => `  - ${rule.text}`));
  return lines.join("\n");
}

/** La voix de la charte, si elle est faite pour le modèle de voix de la génération ; sinon celle des réglages. */
export function charterVoice(charter: Charter, ttsModel: string | undefined): string | undefined {
  return charter.voice && charter.voice.ttsModel === ttsModel ? charter.voice.voice : undefined;
}

/** Le contexte complet d'un client pour Claude : son nom, son contexte, puis sa charte. */
export function clientContext(project: { name: string; context: string; charter?: unknown }): string {
  return [project.name, project.context.trim(), charterPrompt(parseCharter(project.charter))].filter(Boolean).join("\n\n");
}

/** Ce que Claude trouve dans une charte importée (PDF, image, page web, texte) : à relire avant de l'appliquer. */
export const charterImportSchema = z.object({
  colors: z.array(charterColorSchema).max(8),
  fonts: z.array(charterFontSchema).max(4),
  rules: z.array(z.string().trim().min(1).max(200)).max(15),
  /** Une phrase sur ce qui a été trouvé, ou pourquoi presque rien. */
  summary: z.string().trim().min(1).max(300),
});
export type CharterImport = z.infer<typeof charterImportSchema>;

export function charterImportJsonSchema(): Record<string, unknown> {
  const json = z.toJSONSchema(charterImportSchema, { io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** D'où vient la charte à importer : un fichier du client, une page web, ou du texte collé. */
export const charterSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("asset"), assetId: z.string().uuid() }),
  z.object({ kind: z.literal("url"), url: z.string().url().max(2000) }),
  z.object({ kind: z.literal("text"), text: z.string().trim().min(20).max(50_000) }),
]);
export type CharterSource = z.infer<typeof charterSourceSchema>;

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Applique un import : ses couleurs et ses polices remplacent celles de la charte quand il en a trouvé, ses règles
 * s'ajoutent à celles qui y sont déjà (sans doublon).
 */
export function mergeCharterImport(charter: Charter, found: CharterImport, source: string, at: string): Charter {
  const fresh = found.rules.filter((text) => !charter.rules.some((rule) => sameText(rule.text, text)));
  const rules = [...charter.rules, ...fresh.map((text, index) => ({ id: `i${Date.parse(at).toString(36)}${index}`, text, enabled: true, source, at }))].slice(0, 50);
  return { ...charter, colors: found.colors.length ? found.colors : charter.colors, fonts: found.fonts.length ? found.fonts : charter.fonts, rules };
}

/** Retient une suggestion (elle devient une règle) ou l'écarte ; dans les deux cas elle quitte la liste. */
export function settleSuggestion(charter: Charter, id: string, accept: boolean): Charter {
  const suggestion = charter.suggestions.find((item) => item.id === id);
  if (!suggestion) return charter;
  const suggestions = charter.suggestions.filter((item) => item.id !== id);
  if (!accept || charter.rules.some((rule) => sameText(rule.text, suggestion.text))) return { ...charter, suggestions };
  const rule = { id: suggestion.id, text: suggestion.text, enabled: true, source: suggestion.source ? `Dit dans « ${suggestion.source} »` : "", at: suggestion.at };
  return { ...charter, suggestions, rules: [...charter.rules, rule].slice(0, 50) };
}

/** Ajoute les règles repérées dans un retour, sauf celles que la charte a déjà ou propose déjà. */
export function addSuggestions(charter: Charter, texts: readonly string[], from: { creationId: string; source: string; at: string }): Charter {
  const known = [...charter.rules.map((rule) => rule.text), ...charter.suggestions.map((item) => item.text)];
  const fresh = texts.filter((text, index) => text.trim() && !known.some((other) => sameText(other, text)) && texts.findIndex((t) => sameText(t, text)) === index);
  const added = fresh.map((text, index) => ({ id: `s${Date.parse(from.at).toString(36)}${index}`, text: text.trim().slice(0, 200), ...from }));
  return { ...charter, suggestions: [...charter.suggestions, ...added].slice(-20) };
}

/** La tâche d'import confiée au runner : la source, résolue par l'API (un fichier devient sa clé de stockage). */
export const charterImportTaskSchema = z.object({
  taskId: z.string().uuid(),
  projectId: z.string().uuid(),
  ai: resolvedAiSchema,
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("file"), storageKey: z.string().min(1), contentType: z.string(), filename: z.string() }),
    z.object({ kind: z.literal("url"), url: z.string().url() }),
    z.object({ kind: z.literal("text"), text: z.string().min(1) }),
  ]),
});
export type CharterImportTask = z.infer<typeof charterImportTaskSchema>;

/** Ce que la tâche publie à la fin. */
export type CharterImportResult = { ok: true; found: CharterImport } | { ok: false; error: string };

/** Les règles durables qu'un retour contient : 0 à 2, le plus souvent aucune. */
export const ruleSuggestSchema = z.object({ rules: z.array(z.string().trim().min(3).max(200)).max(2) });

export function ruleSuggestJsonSchema(): Record<string, unknown> {
  const json = z.toJSONSchema(ruleSuggestSchema, { io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}
