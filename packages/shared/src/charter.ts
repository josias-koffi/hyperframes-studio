import { z } from "zod";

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

export const charterSchema = z.object({
  colors: z.array(charterColorSchema).max(8).default([]),
  fonts: z.array(charterFontSchema).max(4).default([]),
  rules: z.array(charterRuleSchema).max(50).default([]),
  /** La voix off du client, pour un modèle de voix donné : elle ne vaut que si ce modèle est celui de la génération. */
  voice: z.object({ ttsModel: z.string().min(1), voice: z.string().min(1) }).nullable().default(null),
  /** Le fichier du logo, parmi les fichiers du client (copiés dans `assets/uploads/` de chaque création). */
  logo: z.string().trim().max(200).nullable().default(null),
});

export type CharterColor = z.infer<typeof charterColorSchema>;
export type CharterFont = z.infer<typeof charterFontSchema>;
export type CharterRule = z.infer<typeof charterRuleSchema>;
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
