import { z } from "zod";

/**
 * Le cadrage du réalisateur, première étape d'une création lancée en une phrase (`brief.cadrage: true`) : ce qu'il a
 * compris, au plus trois questions à cliquer (chacune avec une réponse conseillée), et trois directions visuelles parmi
 * les familles de blocs. Écrit par un appel structuré dans `CADRAGE.json`, relu dans la conversation.
 */
export const CADRAGE_KEY = /^[a-z][a-z0-9_]{0,31}$/;

export const cadrageQuestionSchema = z
  .object({
    key: z.string().regex(CADRAGE_KEY, "minuscules, chiffres et _"),
    label: z.string().trim().min(3).max(80),
    options: z.array(z.string().trim().min(1).max(60)).min(2).max(4),
    recommended: z.string().trim().min(1).max(60),
  })
  .refine((question) => question.options.includes(question.recommended), { message: "`recommended` doit être l'une des `options`", path: ["recommended"] });

export const cadrageStyleSchema = z.object({
  /** L'id d'une famille de blocs proposée dans le prompt. */
  family: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(40),
  pitch: z.string().trim().min(5).max(140),
});

export const cadrageSchema = z.object({
  /** Une ou deux phrases à la personne, avant les questions. */
  intro: z.string().trim().min(5).max(400),
  understood: z.object({
    title: z.string().trim().min(2).max(90),
    audience: z.string().trim().min(2).max(140),
    message: z.string().trim().min(2).max(200),
    tone: z.string().trim().min(2).max(100),
  }),
  questions: z.array(cadrageQuestionSchema).max(3),
  styles: z.array(cadrageStyleSchema).min(1).max(3),
});
export type Cadrage = z.infer<typeof cadrageSchema>;

/** Ce que la personne a choisi : une réponse par question, et la famille de blocs retenue. */
export const cadrageChoiceSchema = z.object({
  answers: z.record(z.string().regex(CADRAGE_KEY), z.string().trim().min(1).max(60)).default({}),
  family: z.string().trim().min(1).max(40),
});
export type CadrageChoice = z.infer<typeof cadrageChoiceSchema>;

/** Le schéma JSON de la réponse attendue du modèle, sans la clé `$schema` que certains fournisseurs refusent. */
export function cadrageJsonSchema(): Record<string, unknown> {
  const json = z.toJSONSchema(cadrageSchema, { io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/**
 * Le brief après le cadrage : les réponses et la famille choisies, et le moteur blocs (les familles en sont les styles).
 * Les questions viennent avec leurs libellés, pour que le brief les lise sans `CADRAGE.json`.
 */
export function briefWithCadrage(brief: Record<string, unknown>, cadrage: Cadrage | null, choice: CadrageChoice): Record<string, unknown> {
  const labelled = Object.fromEntries(
    Object.entries(choice.answers).map(([key, answer]) => [cadrage?.questions.find((question) => question.key === key)?.label ?? key, answer]),
  );
  return { ...brief, engine: "blocks", family: choice.family, cadrageAnswers: labelled };
}
